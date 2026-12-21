'use client';

import { Text } from '@mantine/core';
import { use, useEffect, useLayoutEffect, useRef, useState } from 'react';

import MarkdownContent from '../../shared/markdown/MarkdownContent';
import { TargetedCommentContext } from '../comments/TargetedCommentContext';
import DiffLines from './diff/DiffLines';
import FileDiffHeader from './diff/FileDiffHeader';
import UnmatchedCommitComments from './diff/UnmatchedCommitComments';
import WhitespaceHiddenComments from './diff/WhitespaceHiddenComments';
import classes from './FileDiffCard.module.css';
import { buildDiffRows, commentsOffRows } from '@/app/prs/[id]/diff-rows';
import type { CommentDraft } from '@/app/prs/[id]/hooks/useCommentDraft';
import type { ContextLines } from '@/app/prs/[id]/hooks/useContextLines';
import { scrollingAncestor, useNearViewport } from '@/app/prs/[id]/hooks/useNearViewport';
import type { Comment, CommentWithReplies, CommitInfo, FileInfo } from '@/app/prs/[id]/types';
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
import type { DiffChange } from '@/lib/diff-changes';
import { ChangeType, ReviewedVia } from '@/lib/enum';

interface FileDiffCardProps {
  file: FileInfo;
  diff: string;
  // Whether `diff` is made without lines that differ only in whitespace (see
  // PRData.whitespaceHidden), and whether this file's changes are all
  // whitespace.
  whitespaceHidden?: boolean;
  whitespaceOnly?: boolean;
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
  // The file the Files tab's keyboard shortcuts apply to - see
  // useReviewKeyboard.
  isCurrent?: boolean;
  isExpanded: boolean;
  toggleFile: (path: string) => void;
  isPreview: boolean;
  togglePreview: (path: string) => void;
  // The page's one comment draft - see useCommentDraft.
  draft: CommentDraft;
  addComment: () => void;
  // See the props of the same names on DiffLines.
  reviewedChanges?: number[];
  pendingReviewedChanges?: Record<number, boolean>;
  onToggleChangeReviewed?: (change: DiffChange, index: number, isReviewed: boolean) => void;
}

// The height of a .diff-line in globals.css.
const LINE_HEIGHT_PX = 20;

// One file's diff on the Files tab. The part below the header renders once
// the card comes near the visible area, when it holds the comment a link
// jumps to (see TargetedCommentContext), or when the browser's find in page
// matches its text (see FindablePlaceholder): a large PR's Files tab would
// otherwise render every file's lines on load. Until then a placeholder of
// about the same height keeps the cards below in place.
export default function FileDiffCard({
  file,
  diff,
  whitespaceHidden = false,
  whitespaceOnly = false,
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
  isCurrent = false,
  isExpanded,
  toggleFile,
  isPreview,
  togglePreview,
  draft,
  addComment,
  reviewedChanges,
  onToggleChangeReviewed,
  pendingReviewedChanges,
}: FileDiffCardProps) {
  const diffLines = parseFileDiff(diff, file.path);
  const diffMeta = parseFileDiffMeta(diff, file.path);
  const isMd = isMarkdownFile(file.path);

  const cardRef = useRef<HTMLDivElement>(null);
  const targetedUuid = use(TargetedCommentContext);
  const holdsTarget =
    targetedUuid !== null &&
    [...fileComments, ...commitSpecificComments].some((c) => c.comment.uuid === targetedUuid);
  const [found, setFound] = useState(false);
  const foundAtRef = useRef<FoundAt | null>(null);
  const nearViewport = useNearViewport(cardRef, holdsTarget || found);

  // After a find in page renders the lines, scrolls the line the browser
  // scrolled to back to where it was: the rendered lines and the cards around
  // them aren't exactly as tall as their placeholders.
  useLayoutEffect(() => {
    const foundAt = foundAtRef.current;
    const card = cardRef.current;
    if (!nearViewport || !foundAt || !card) return;
    foundAtRef.current = null;
    const row = card.querySelector(`[data-row-idx="${foundAt.rowIdx}"]`);
    const root = scrollingAncestor(card) ?? document.scrollingElement;
    if (row && root) {
      root.scrollBy({ top: row.getBoundingClientRect().top - foundAt.top, behavior: 'instant' });
    }
  }, [nearViewport]);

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

  // While whitespace is hidden, a comment on a line that is not in the diff
  // is listed above it instead.
  const hiddenComments = whitespaceHidden
    ? commentsOffRows(buildDiffRows(diffLines), fileComments)
    : [];
  const inlineComments =
    hiddenComments.length > 0
      ? fileComments.filter((c) => !hiddenComments.includes(c))
      : fileComments;

  const editorUrl =
    repoPath && file.changeType !== ChangeType.Deleted
      ? vscodeFileUrl(repoPath, file.path, parseHunkRanges(diffLines)[0]?.newStart || 1)
      : null;

  return (
    <div
      ref={cardRef}
      id={`file-${file.path.replace(/[^a-zA-Z0-9]/g, '-')}`}
      className="file-diff"
      data-current={isCurrent || undefined}
    >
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
        <FindablePlaceholder
          lines={diffLines.slice(
            0,
            placeholderLines(diffLines.length, contextLines.showsAllLines(file.path)),
          )}
          comments={[...fileComments, ...commitSpecificComments]}
          onFound={(foundAt) => {
            foundAtRef.current = foundAt;
            setFound(true);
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

      {isExpanded && nearViewport && <WhitespaceHiddenComments items={hiddenComments} />}

      {isExpanded && nearViewport && !isPreview && whitespaceOnly && (
        <Text ta="center" p="md" fz="sm" c="dimmed">
          Only whitespace changed in this file
        </Text>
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
          fileComments={inlineComments}
          matchedCommitComments={matched}
          commits={commits}
          displayedCommitSha={displayedCommitSha}
          contextLines={contextLines}
          draft={draft}
          addComment={addComment}
          prId={prId}
          onJumpToComment={onJumpToComment}
          reviewedChanges={reviewedChanges}
          allChangesReviewed={isReviewed}
          onToggleChangeReviewed={onToggleChangeReviewed}
          pendingReviewedChanges={pendingReviewedChanges}
        />
      )}
    </div>
  );
}

// The number of lines DiffLines shows at first: all of them, or
// MAX_LINES_DEFAULT of a larger diff until all are shown.
const placeholderLines = (lineCount: number, showsAllLines: boolean) =>
  showsAllLines ? lineCount : Math.min(lineCount, MAX_LINES_DEFAULT);

// The diff row a find in page scrolled to, and its top in viewport
// coordinates.
interface FoundAt {
  rowIdx: number;
  top: number;
}

// Stands in for a card's lines until they render: as tall as the lines, with
// their text and the comments' text in an element marked hidden="until-found".
// The browser doesn't lay that element out, but its find in page searches it
// and fires beforematch on it before showing a match. In the next frame, once
// the browser has scrolled the match to the middle of the visible area, this
// calls onFound with the line there, or null when that is comment text.
// React 19 renders `hidden` only as a boolean attribute, so the effect sets the
// until-found value. Browsers without until-found treat it as hidden.
function FindablePlaceholder({
  lines,
  comments,
  onFound,
}: {
  lines: string[];
  comments: CommentWithReplies[];
  onFound: (foundAt: FoundAt | null) => void;
}) {
  const textRef = useRef<HTMLDivElement>(null);
  const lineCount = lines.length;
  const onFoundRef = useRef(onFound);
  onFoundRef.current = onFound;

  useEffect(() => {
    const element = textRef.current;
    if (!element) return;
    element.setAttribute('hidden', 'until-found');
    let frame = 0;
    const handleBeforeMatch = () => {
      frame = requestAnimationFrame(() => {
        const root = scrollingAncestor(element);
        // Without a scrolling ancestor the page scrolls, and its visible part
        // starts below the scroll padding (the sticky tab bar).
        const padding =
          parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
        const { top, height } = root?.getBoundingClientRect() ?? {
          top: padding,
          height: window.innerHeight - padding,
        };
        const textTop = element.getBoundingClientRect().top;
        const rowIdx = Math.floor((top + height / 2 - textTop) / LINE_HEIGHT_PX);
        onFoundRef.current(
          rowIdx >= 0 && rowIdx < lineCount
            ? { rowIdx, top: textTop + rowIdx * LINE_HEIGHT_PX }
            : null,
        );
      });
    };
    element.addEventListener('beforematch', handleBeforeMatch);
    return () => {
      element.removeEventListener('beforematch', handleBeforeMatch);
      cancelAnimationFrame(frame);
    };
  }, [lineCount]);

  const text = [
    ...lines.map((line) => (line.startsWith('@@') ? line : line.slice(1))),
    ...comments.flatMap(({ comment, replies }) => [
      comment.content,
      ...replies.map((reply) => reply.content),
    ]),
  ].join('\n');

  return (
    <div className={classes.placeholder} style={{ height: lines.length * LINE_HEIGHT_PX }}>
      <div ref={textRef} hidden className={classes.findableText}>
        {text}
      </div>
    </div>
  );
}
