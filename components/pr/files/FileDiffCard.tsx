'use client';

import { Text } from '@mantine/core';
import { use, useRef } from 'react';

import MarkdownContent from '../../shared/markdown/MarkdownContent';
import { TargetedCommentContext } from '../comments/TargetedCommentContext';
import DiffLines from './diff/DiffLines';
import FileDiffHeader from './diff/FileDiffHeader';
import UnmatchedCommitComments from './diff/UnmatchedCommitComments';
import classes from './FileDiffCard.module.css';
import type { CommentDraft } from '@/app/prs/[id]/hooks/useCommentDraft';
import type { ContextLines } from '@/app/prs/[id]/hooks/useContextLines';
import { useNearViewport } from '@/app/prs/[id]/hooks/useNearViewport';
import type {
  Comment,
  CommentWithReplies,
  CommitInfo,
  FileInfo,
  ReviewedVia,
} from '@/app/prs/[id]/types';
import type { AnchorMatch } from '@/app/prs/[id]/utils';
import {
  findAnchorMatchInDiff,
  getFileContentFromDiff,
  isMarkdownFile,
  MAX_LINES_DEFAULT,
  parseFileDiff,
  parseFileDiffMeta,
  parseHunkRanges,
  vscodeFileUrl,
} from '@/app/prs/[id]/utils';
import { ChangeType } from '@/lib/enum';

interface FileDiffCardProps {
  file: FileInfo;
  diff: string;
  fileComments: CommentWithReplies[];
  // Line comments made against one specific commit's diff, for this file -
  // only ever non-empty while viewing the cumulative diff (see
  // getCommitSpecificFileComments in page.tsx). Rendered at the line their
  // anchor matches, or else in a commit-tagged list above the diff, since a
  // commit-relative line number has no reliable position in the cumulative
  // diff.
  commitSpecificComments: CommentWithReplies[];
  commits: CommitInfo[];
  // The commit whose diff is being rendered, or null for the cumulative
  // base...head diff. Only used to scope expanded-context lines to the right
  // revision of the file - see contextCacheKey.
  displayedCommitSha: string | null;
  contextLines: ContextLines;
  // The PR's checkout on disk, for the "open in editor" link; null when it's
  // no longer there.
  repoPath: string | null;
  isReviewed: boolean;
  // Set when the mark follows from the autosquash preview or its commits
  // rather than being made here - see ReviewedMark.via.
  reviewedVia?: ReviewedVia;
  toggleReviewed: () => void;
  prId: string;
  onJumpToComment: (comment: Comment) => void;
  isExpanded: boolean;
  toggleFile: (path: string) => void;
  isPreview: boolean;
  togglePreview: (path: string) => void;
  // The page's one comment draft - see useCommentDraft.
  draft: CommentDraft;
  addComment: () => void;
}

// The height of a .diff-line in globals.css.
const LINE_HEIGHT_PX = 20;

// One file's diff on the Files tab. The part below the header renders once
// the card comes near the visible area, or when it holds the comment a link
// jumps to (see TargetedCommentContext): a large PR's Files tab would
// otherwise render every file's lines on load. Until then a placeholder of
// about the same height keeps the cards below in place.
export default function FileDiffCard({
  file,
  diff,
  fileComments,
  commitSpecificComments,
  commits,
  displayedCommitSha,
  contextLines,
  repoPath,
  isReviewed,
  reviewedVia,
  toggleReviewed,
  prId,
  onJumpToComment,
  isExpanded,
  toggleFile,
  isPreview,
  togglePreview,
  draft,
  addComment,
}: FileDiffCardProps) {
  const diffLines = parseFileDiff(diff, file.path);
  const diffMeta = parseFileDiffMeta(diff, file.path);
  const isMd = isMarkdownFile(file.path);

  const cardRef = useRef<HTMLDivElement>(null);
  const targetedUuid = use(TargetedCommentContext);
  const holdsTarget =
    targetedUuid !== null &&
    [...fileComments, ...commitSpecificComments].some((c) => c.comment.uuid === targetedUuid);
  const nearViewport = useNearViewport(cardRef, holdsTarget);

  // A commit-specific comment renders inline, right at its matched line,
  // when its anchor content still uniquely identifies a line in THIS
  // (cumulative) diff - otherwise it falls back to the commit-tagged list
  // above the diff rather than risk landing on the wrong line. See
  // findAnchorMatchInDiff for the matching rules.
  const matched: { item: CommentWithReplies; match: AnchorMatch }[] = [];
  const unmatched: CommentWithReplies[] = [];
  for (const item of commitSpecificComments) {
    const match = findAnchorMatchInDiff(
      diffLines,
      item.comment.anchor_content,
      item.comment.anchor_context_before,
      item.comment.anchor_context_after,
      item.comment.line_type,
    );
    if (match) matched.push({ item, match });
    else unmatched.push(item);
  }

  const editorUrl =
    repoPath && file.changeType !== ChangeType.Deleted
      ? vscodeFileUrl(repoPath, file.path, parseHunkRanges(diffLines)[0]?.newStart || 1)
      : null;

  return (
    <div ref={cardRef} id={`file-${file.path.replace(/[^a-zA-Z0-9]/g, '-')}`} className="file-diff">
      <FileDiffHeader
        file={file}
        modeChange={diffMeta.modeChange}
        isExpanded={isExpanded}
        onToggle={() => toggleFile(file.path)}
        preview={isMd ? { active: isPreview, onToggle: () => togglePreview(file.path) } : null}
        editorUrl={editorUrl}
        isReviewed={isReviewed}
        reviewedVia={reviewedVia}
        onToggleReviewed={toggleReviewed}
      />

      {isExpanded && !nearViewport && (
        <div
          className={classes.placeholder}
          style={{
            height:
              placeholderLines(diffLines.length, contextLines.showsAllLines(file.path)) *
              LINE_HEIGHT_PX,
          }}
        />
      )}

      {isExpanded && nearViewport && (
        <UnmatchedCommitComments
          items={unmatched}
          commits={commits}
          prId={prId}
          onJumpToComment={onJumpToComment}
        />
      )}

      {isExpanded && nearViewport && isPreview && isMd && (
        <MarkdownContent className={classes.preview}>
          {getFileContentFromDiff(diff, file.path)}
        </MarkdownContent>
      )}

      {isExpanded && nearViewport && !isPreview && diffMeta.binary && (
        <Text ta="center" p="md" fz="sm" c="dimmed">
          Binary file not shown
        </Text>
      )}

      {isExpanded && nearViewport && !isPreview && (
        <DiffLines
          filePath={file.path}
          diffLines={diffLines}
          canExpand={file.changeType !== ChangeType.Deleted}
          fileComments={fileComments}
          matchedCommitComments={matched}
          commits={commits}
          displayedCommitSha={displayedCommitSha}
          contextLines={contextLines}
          draft={draft}
          addComment={addComment}
          prId={prId}
          onJumpToComment={onJumpToComment}
        />
      )}
    </div>
  );
}

// The number of lines DiffLines shows at first: all of them, or
// MAX_LINES_DEFAULT of a larger diff until all are shown.
const placeholderLines = (lineCount: number, showsAllLines: boolean) =>
  showsAllLines ? lineCount : Math.min(lineCount, MAX_LINES_DEFAULT);
