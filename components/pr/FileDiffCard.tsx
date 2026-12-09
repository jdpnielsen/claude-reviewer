'use client';

import {
  Check,
  ChevronDown,
  ChevronRight,
  Code,
  ExternalLink,
  Eye,
  GitCommit,
  MoreHorizontal,
  Plus,
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

import CollapsibleCommentThread from './CollapsibleCommentThread';
import CommentLink from './CommentLink';
import MarkdownContent from './MarkdownContent';
import NewCommentForm from './NewCommentForm';
import SyntaxLine from './SyntaxLine';
import type {
  Comment,
  CommentingAt,
  CommentWithReplies,
  CommitInfo,
  EditingComment,
  FileInfo,
  LastClickedLine,
  ReviewedVia,
} from '@/app/prs/[id]/types';
import {
  contextCacheKey,
  findAnchorMatchInDiff,
  getCrossSideRange,
  getFileContentFromDiff,
  getLanguage,
  getRangeTextFromDiff,
  isMarkdownFile,
  linesAvailableAbove,
  linesAvailableBelow,
  MAX_LINES_DEFAULT,
  parseFileDiff,
  parseFileDiffMeta,
  parseHunkRanges,
  VIA_TITLES,
  vscodeFileUrl,
} from '@/app/prs/[id]/utils';
import { ChangeType, CommentResolutionMode, LineType } from '@/lib/enum';

interface FileDiffCardProps {
  file: FileInfo;
  diff: string;
  fileComments: CommentWithReplies[];
  // Line comments made against one specific commit's diff, for this file -
  // only ever non-empty while viewing the cumulative diff (see
  // getCommitSpecificFileComments in page.tsx). Rendered as their own
  // commit-tagged list rather than inline, since a commit-relative line
  // number has no reliable position in the cumulative diff.
  commitSpecificComments: CommentWithReplies[];
  commits: CommitInfo[];
  // The commit whose diff is being rendered, or null for the cumulative
  // base...head diff. Only used to scope expanded-context lines to the right
  // revision of the file - see contextCacheKey.
  displayedCommitSha: string | null;
  // How many lines this file has at that commit, once a context response has
  // said so (see fetchContext); null until then. Bounds how far the last hunk
  // can expand downwards - nothing else can tell the client where the file
  // ends, since a diff only describes the parts that changed.
  fileLineCount: number | null;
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
  showAllLines: Set<string>;
  setShowAllLines: Dispatch<SetStateAction<Set<string>>>;
  expandedContext: Map<string, string[]>;
  loadingContext: Set<string>;
  fetchContext: (filePath: string, startLine: number, endLine: number, key: string) => void;
  commentingAt: CommentingAt | null;
  setCommentingAt: Dispatch<SetStateAction<CommentingAt | null>>;
  openLineComment: (target: CommentingAt) => void;
  lastClickedLine: LastClickedLine | null;
  setLastClickedLine: Dispatch<SetStateAction<LastClickedLine | null>>;
  isSelectingComment: boolean;
  setIsSelectingComment: Dispatch<SetStateAction<boolean>>;
  newComment: string;
  setNewComment: Dispatch<SetStateAction<string>>;
  resolutionMode: CommentResolutionMode;
  setResolutionMode: Dispatch<SetStateAction<CommentResolutionMode>>;
  addComment: () => void;
  editingComment: EditingComment | null;
  setEditingComment: Dispatch<SetStateAction<EditingComment | null>>;
  editComment: () => void;
  replyingTo: string | null;
  setReplyingTo: Dispatch<SetStateAction<string | null>>;
  replyContent: string;
  setReplyContent: Dispatch<SetStateAction<string>>;
  addReply: (commentUuid: string) => void;
  insertReplySuggestion: (comment: Comment) => void;
  resolveComment: (commentUuid: string, resolved: boolean) => void;
  deleteComment: (commentUuid: string, replyCount: number) => void;
  deleteReply: (commentUuid: string, replyUuid: string) => void;
}

export default function FileDiffCard({
  file,
  diff,
  fileComments,
  commitSpecificComments,
  commits,
  displayedCommitSha,
  fileLineCount,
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
  showAllLines,
  setShowAllLines,
  expandedContext,
  loadingContext,
  fetchContext,
  commentingAt,
  setCommentingAt,
  openLineComment,
  lastClickedLine,
  setLastClickedLine,
  isSelectingComment,
  setIsSelectingComment,
  newComment,
  setNewComment,
  resolutionMode,
  setResolutionMode,
  addComment,
  editingComment,
  setEditingComment,
  editComment,
  replyingTo,
  setReplyingTo,
  replyContent,
  setReplyContent,
  addReply,
  insertReplySuggestion,
  resolveComment,
  deleteComment,
  deleteReply,
}: FileDiffCardProps) {
  const diffLines = parseFileDiff(diff, file.path);
  const diffMeta = parseFileDiffMeta(diff, file.path);
  const isMd = isMarkdownFile(file.path);

  // A commit-specific comment renders inline, right at its matched line,
  // when its anchor content still uniquely identifies a line in THIS
  // (cumulative) diff - otherwise it falls back to the commit-tagged list
  // below rather than risk landing on the wrong line. See
  // findAnchorMatchInDiff for the matching rules.
  const commitSpecificMatches = commitSpecificComments.map((item) => ({
    item,
    match: findAnchorMatchInDiff(
      diffLines,
      item.comment.anchor_content,
      item.comment.anchor_context_before,
      item.comment.anchor_context_after,
      item.comment.line_type,
    ),
  }));
  const unmatchedCommitSpecificComments = commitSpecificMatches
    .filter(({ match }) => match === null)
    .map(({ item }) => item);

  const seedSuggestionLines =
    commentingAt?.file === file.path
      ? getRangeTextFromDiff(
          diffLines,
          commentingAt.startLine,
          commentingAt.endLine,
          commentingAt.lineType,
        )
      : [];

  return (
    <div id={`file-${file.path.replace(/[^a-zA-Z0-9]/g, '-')}`} className="file-diff">
      <div className="file-header">
        <div
          className="file-header-left"
          role="button"
          tabIndex={0}
          onClick={() => toggleFile(file.path)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggleFile(file.path);
            }
          }}
        >
          {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          <span className="file-path">{file.path}</span>
          <span className="file-badge">{file.changeType}</span>
          {diffMeta.modeChange && (
            <span className="file-mode-change" title="File mode changed">
              {diffMeta.modeChange.from} → {diffMeta.modeChange.to}
            </span>
          )}
        </div>
        {isMd && isExpanded && (
          <button
            className={`preview-toggle ${isPreview ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              togglePreview(file.path);
            }}
          >
            {isPreview ? <Code size={14} /> : <Eye size={14} />}
            {isPreview ? 'Raw' : 'Preview'}
          </button>
        )}
        {repoPath && file.changeType !== ChangeType.Deleted && (
          <a
            className="open-in-editor"
            href={vscodeFileUrl(repoPath, file.path, parseHunkRanges(diffLines)[0]?.newStart || 1)}
            title="Open in VS Code, at the first change"
          >
            <ExternalLink size={14} />
            Open
          </a>
        )}
        <button
          type="button"
          className={`reviewed-toggle ${isReviewed ? 'active' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            toggleReviewed();
          }}
          title={
            isReviewed
              ? reviewedVia
                ? `${VIA_TITLES[reviewedVia]} - unmarking unmarks it there too`
                : 'Marked reviewed'
              : 'Mark this file as reviewed'
          }
        >
          <Check size={14} />
          {isReviewed
            ? reviewedVia
              ? `Reviewed (via ${reviewedVia})`
              : 'Reviewed'
            : 'Mark reviewed'}
        </button>
      </div>

      {isExpanded && unmatchedCommitSpecificComments.length > 0 && (
        <div className="commit-specific-comments">
          <div className="commit-specific-comments-heading">
            Comments on individual commits ({unmatchedCommitSpecificComments.length}) - made against
            a single commit&apos;s diff, and their line couldn&apos;t be confidently matched to this
            one
          </div>
          {unmatchedCommitSpecificComments.map((item) => {
            const commitAt = commits.find((c) => c.sha === item.comment.commit_sha);
            return (
              <div key={item.comment.uuid} className="commit-specific-comment-row">
                <div
                  className="thread-commit-badge"
                  title={`Commented while viewing ${commitAt?.message ?? item.comment.commit_sha}`}
                >
                  <GitCommit size={12} />
                  <span className="commit-sha">
                    {commitAt?.shortSha ?? item.comment.commit_sha?.slice(0, 7)}
                  </span>
                  <span className="thread-commit-message">
                    {commitAt?.message ?? 'unknown commit'}
                  </span>
                  <CommentLink prId={prId} comment={item.comment} onJumpToComment={onJumpToComment}>
                    View in commit
                  </CommentLink>
                </div>
                <CollapsibleCommentThread
                  item={item}
                  editingComment={editingComment}
                  setEditingComment={setEditingComment}
                  editComment={editComment}
                  resolveComment={resolveComment}
                  deleteComment={deleteComment}
                  deleteReply={deleteReply}
                  replyingTo={replyingTo}
                  setReplyingTo={setReplyingTo}
                  replyContent={replyContent}
                  setReplyContent={setReplyContent}
                  addReply={addReply}
                  insertReplySuggestion={insertReplySuggestion}
                />
              </div>
            );
          })}
        </div>
      )}

      {isExpanded && isPreview && isMd && (
        <MarkdownContent className="markdown-preview">
          {getFileContentFromDiff(diff, file.path)}
        </MarkdownContent>
      )}

      {isExpanded && !isPreview && diffMeta.binary && (
        <div className="diff-notice">Binary file not shown</div>
      )}

      {isExpanded && !isPreview && (
        <div className="diff-content">
          {(() => {
            let oldLineNum = 0;
            let newLineNum = 0;
            let hunkIndex = -1;
            let hunkStartLine = 0;

            // Pre-process to find hunk boundaries
            const hunkStarts: number[] = [];
            diffLines.forEach((line, idx) => {
              if (line.startsWith('@@')) {
                hunkStarts.push(idx);
              }
            });
            // Which new-side lines each hunk covers, so each one's expand
            // controls can be bounded by its neighbours - see
            // linesAvailableAbove/Below.
            const hunkRanges = parseHunkRanges(diffLines);
            // A deleted file has no new-side content at all, so there is
            // nothing to expand into in either direction.
            const canExpand = file.changeType !== ChangeType.Deleted;
            const EXPAND_STEP = 10;

            // Limit lines for large diffs unless "show all" is enabled
            const isLargeDiff = diffLines.length > MAX_LINES_DEFAULT;
            const shouldLimit = isLargeDiff && !showAllLines.has(file.path);
            const linesToRender = shouldLimit ? diffLines.slice(0, MAX_LINES_DEFAULT) : diffLines;

            return (
              <>
                {linesToRender.map((line, idx) => {
                  // Parse hunk header for line numbers
                  if (line.startsWith('@@')) {
                    hunkIndex++;
                    const match = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)/);
                    if (match) {
                      oldLineNum = parseInt(match[1]) - 1;
                      newLineNum = parseInt(match[2]) - 1;
                      hunkStartLine = newLineNum + 1;
                    }
                  }

                  // Track line numbers based on line type
                  let displayOldLine = '';
                  let displayNewLine = '';
                  let indicator = ' ';

                  if (line.startsWith('@@')) {
                    // Hunk header - no line numbers
                  } else if (line.startsWith('+')) {
                    newLineNum++;
                    displayNewLine = String(newLineNum);
                    indicator = '+';
                  } else if (line.startsWith('-')) {
                    oldLineNum++;
                    displayOldLine = String(oldLineNum);
                    indicator = '-';
                  } else {
                    // Context line
                    oldLineNum++;
                    newLineNum++;
                    displayOldLine = String(oldLineNum);
                    displayNewLine = String(newLineNum);
                  }

                  const currentLine = newLineNum;
                  const anchorLine = line.startsWith('-') ? oldLineNum : newLineNum;
                  const anchorLineType: LineType = line.startsWith('-')
                    ? LineType.Old
                    : LineType.New;
                  // Frozen per-iteration snapshot — hunkIndex itself is a single mutable
                  // binding shared across the whole render pass, so closures (e.g. the
                  // click handler below) must not capture it directly.
                  const currentHunkIndex = hunkIndex;

                  // Renders the comment thread once, at the range's end line
                  const lineComments = fileComments.filter((c) => {
                    if (line.startsWith('@@')) return false;
                    const sideMatches = line.startsWith('-')
                      ? c.comment.line_type === LineType.Old
                      : c.comment.line_type !== LineType.Old;
                    return sideMatches && anchorLine === c.comment.end_line_number;
                  });

                  // Commit-specific comments whose anchor matched this exact
                  // line - see the commitSpecificMatches computation above.
                  const matchedCommitComments = line.startsWith('@@')
                    ? []
                    : commitSpecificMatches.filter(
                        ({ match }) =>
                          match !== null &&
                          match.anchorLine === anchorLine &&
                          match.lineType === anchorLineType,
                      );

                  // Persistent highlight for every line within a saved comment's range,
                  // including its Old-side paired range (a deleted+added line pair), if any.
                  const isInSavedCommentRange = fileComments.some((c) => {
                    if (line.startsWith('@@')) return false;
                    const sideMatches = line.startsWith('-')
                      ? c.comment.line_type === LineType.Old
                      : c.comment.line_type !== LineType.Old;
                    if (
                      sideMatches &&
                      anchorLine >= c.comment.line_number &&
                      anchorLine <= c.comment.end_line_number
                    ) {
                      return true;
                    }
                    return (
                      line.startsWith('-') &&
                      c.comment.paired_line_number !== null &&
                      c.comment.paired_end_line_number !== null &&
                      anchorLine >= c.comment.paired_line_number &&
                      anchorLine <= c.comment.paired_end_line_number
                    );
                  });

                  // Persistent highlight for the in-progress (not yet submitted) selection,
                  // including its paired range, if any.
                  const isInPendingSelection =
                    !!commentingAt &&
                    commentingAt.file === file.path &&
                    ((commentingAt.lineType === anchorLineType &&
                      anchorLine >= commentingAt.startLine &&
                      anchorLine <= commentingAt.endLine) ||
                      (line.startsWith('-') &&
                        commentingAt.pairedStartLine !== undefined &&
                        commentingAt.pairedEndLine !== undefined &&
                        anchorLine >= commentingAt.pairedStartLine &&
                        anchorLine <= commentingAt.pairedEndLine));

                  const rangeClass = isInPendingSelection
                    ? 'line-selecting'
                    : isInSavedCommentRange
                      ? 'line-in-comment-range'
                      : '';
                  const lineClasses = [
                    line.startsWith('+')
                      ? 'line-add'
                      : line.startsWith('-')
                        ? 'line-del'
                        : line.startsWith('@@')
                          ? 'line-hunk'
                          : 'line-ctx',
                    rangeClass,
                  ]
                    .filter(Boolean)
                    .join(' ');

                  // Check if this is the last line before next hunk or end of file
                  const nextHunkIdx = hunkStarts[hunkIndex + 1];
                  const isLastLineOfHunk =
                    nextHunkIdx !== undefined
                      ? idx === nextHunkIdx - 1
                      : idx === diffLines.length - 1;

                  // Context expansion keys - scoped to the commit on screen, since
                  // the same hunk index means different lines in a different diff.
                  const expandUpKey = contextCacheKey(
                    displayedCommitSha,
                    file.path,
                    hunkIndex,
                    'up',
                  );
                  const expandDownKey = contextCacheKey(
                    displayedCommitSha,
                    file.path,
                    hunkIndex,
                    'down',
                  );
                  const expandedUpLines = expandedContext.get(expandUpKey) || [];
                  const expandedDownLines = expandedContext.get(expandDownKey) || [];

                  // Calculate how many more lines we've already expanded
                  const expandedUpCount = expandedUpLines.length;
                  const expandedDownCount = expandedDownLines.length;

                  // Unseen lines left in the gap on either side of this hunk.
                  // Zero hides the control: a button that fetches nothing reads
                  // as "there's more here" and, at the end of a file, never goes
                  // away no matter how often it's pressed.
                  const availableAbove = canExpand
                    ? linesAvailableAbove(hunkRanges, currentHunkIndex, expandedUpCount)
                    : 0;
                  const availableBelow = canExpand
                    ? linesAvailableBelow(
                        hunkRanges,
                        currentHunkIndex,
                        expandedDownCount,
                        fileLineCount,
                      )
                    : 0;
                  const upStep = Math.min(EXPAND_STEP, availableAbove);
                  const downStep = Math.min(EXPAND_STEP, availableBelow);
                  // Frozen per-iteration snapshots, for the same reason as
                  // currentHunkIndex: hunkStartLine is one mutable binding shared
                  // across the render pass, so by the time a click handler runs it
                  // holds the *last* hunk's start line, not this hunk's.
                  const hunkNewStart = hunkRanges[currentHunkIndex]?.newStart ?? hunkStartLine;
                  // The header's own end rather than the running newLineNum: any
                  // row the walk miscounts as context drifts newLineNum past the
                  // hunk, and expanding from there asks for a range that
                  // linesAvailableBelow - which trusts the header - has already
                  // ruled out. Those two disagreeing is what left the control
                  // fetching nothing yet never running out of lines to offer.
                  const hunkNewEnd = hunkRanges[currentHunkIndex]?.newEnd ?? currentLine;

                  // Extends the in-progress comment range from the current shift-click/drag
                  // anchor (lastClickedLine) to this row, mirroring GitHub's line-range
                  // selection - either a same-side range, or (for an adjacent deleted+added
                  // pair) a cross-side one. Returns false if this row can't extend the
                  // anchor at all (different file/hunk, or a non-adjacent cross-side jump),
                  // so the caller can fall back to starting a fresh single-line selection.
                  // Deliberately never updates lastClickedLine itself, so repeated
                  // shift-clicks and a continued drag keep extending from the original
                  // anchor rather than a moving one.
                  const extendCommentRange = (): boolean => {
                    if (
                      !lastClickedLine ||
                      lastClickedLine.file !== file.path ||
                      lastClickedLine.hunkIndex !== currentHunkIndex
                    ) {
                      return false;
                    }
                    if (lastClickedLine.lineType === anchorLineType) {
                      setCommentingAt({
                        file: file.path,
                        startLine: Math.min(lastClickedLine.line, anchorLine),
                        endLine: Math.max(lastClickedLine.line, anchorLine),
                        lineType: anchorLineType,
                      });
                      return true;
                    }
                    // A cross-side link only becomes one comment when it lands in the same
                    // contiguous deleted+added block as the anchor - see getCrossSideRange.
                    const crossSideRange = getCrossSideRange(
                      diffLines,
                      lastClickedLine.rowIdx,
                      idx,
                    );
                    if (!crossSideRange) return false;
                    setCommentingAt({
                      file: file.path,
                      startLine: crossSideRange.newStart,
                      endLine: crossSideRange.newEnd,
                      lineType: LineType.New,
                      pairedStartLine: crossSideRange.oldStart,
                      pairedEndLine: crossSideRange.oldEnd,
                    });
                    return true;
                  };

                  return (
                    <div key={idx}>
                      {/* Hide @@ header, just show expand buttons */}
                      {!line.startsWith('@@') && (
                        <div className={`diff-line ${lineClasses}`}>
                          <span
                            className="line-gutter"
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                openLineComment({
                                  file: file.path,
                                  startLine: anchorLine,
                                  endLine: anchorLine,
                                  lineType: anchorLineType,
                                });
                                setLastClickedLine({
                                  file: file.path,
                                  hunkIndex: currentHunkIndex,
                                  line: anchorLine,
                                  lineType: anchorLineType,
                                  rowIdx: idx,
                                });
                              }
                            }}
                            onMouseDown={(e) => {
                              if (e.button !== 0) return;
                              // Blocks native text-selection-drag from starting here, so a
                              // drag across gutter rows is unambiguously a range selection.
                              e.preventDefault();
                              // Suppresses the comment form until mouseup - see
                              // isSelectingComment's doc comment in page.tsx.
                              setIsSelectingComment(true);
                              if (e.shiftKey && extendCommentRange()) return;
                              openLineComment({
                                file: file.path,
                                startLine: anchorLine,
                                endLine: anchorLine,
                                lineType: anchorLineType,
                              });
                              setLastClickedLine({
                                file: file.path,
                                hunkIndex: currentHunkIndex,
                                line: anchorLine,
                                lineType: anchorLineType,
                                rowIdx: idx,
                              });
                            }}
                            onMouseEnter={(e) => {
                              // A drag (left button held while entering a new row) extends
                              // the selection exactly like a shift-click onto this row. A
                              // row that can't extend the anchor just leaves the drag
                              // stalled at the last valid range, rather than resetting it.
                              if (e.buttons === 1) extendCommentRange();
                            }}
                          >
                            <span className={`line-num line-num-old ${lineClasses}`}>
                              {displayOldLine}
                            </span>
                            <span className={`line-num line-num-new ${lineClasses}`}>
                              {displayNewLine}
                            </span>
                            <span className={`line-indicator ${lineClasses}`}>{indicator}</span>
                          </span>
                          <span className={`line-content ${lineClasses}`}>
                            <SyntaxLine code={line.slice(1)} language={getLanguage(file.path)} />
                          </span>
                        </div>
                      )}

                      {/* Expand up button - inside hunk, right after @@ header */}
                      {line.startsWith('@@') && availableAbove > 0 && (
                        <div className="expand-context-divider inside-hunk">
                          <button
                            className="expand-context-btn expand-up"
                            onClick={() => {
                              const end = hunkNewStart - expandedUpCount - 1;
                              const start = Math.max(1, end - upStep + 1);
                              fetchContext(file.path, start, end, expandUpKey);
                            }}
                            title={`Show ${upStep} more lines above`}
                          >
                            {loadingContext.has(expandUpKey) ? (
                              <MoreHorizontal size={10} />
                            ) : (
                              <Plus size={10} />
                            )}
                          </button>
                        </div>
                      )}

                      {/* Show already expanded lines above (after @@ header) */}
                      {line.startsWith('@@') &&
                        expandedUpLines.length > 0 &&
                        expandedUpLines.map((expandedLine, i) => {
                          const lineNum = hunkStartLine - expandedUpLines.length + i;
                          return (
                            <div
                              key={`expanded-up-${i}`}
                              className="diff-line line-ctx expanded-context"
                            >
                              <span className="line-num line-num-old line-ctx">{lineNum}</span>
                              <span className="line-num line-num-new line-ctx">{lineNum}</span>
                              <span className="line-indicator line-ctx"> </span>
                              <span className="line-content line-ctx">
                                <SyntaxLine code={expandedLine} language={getLanguage(file.path)} />
                              </span>
                            </div>
                          );
                        })}

                      {/* Inline comments with replies */}
                      {lineComments.map((commentWithReplies) => (
                        <CollapsibleCommentThread
                          key={commentWithReplies.comment.uuid}
                          item={commentWithReplies}
                          editingComment={editingComment}
                          setEditingComment={setEditingComment}
                          editComment={editComment}
                          resolveComment={resolveComment}
                          deleteComment={deleteComment}
                          deleteReply={deleteReply}
                          replyingTo={replyingTo}
                          setReplyingTo={setReplyingTo}
                          replyContent={replyContent}
                          setReplyContent={setReplyContent}
                          addReply={addReply}
                          insertReplySuggestion={insertReplySuggestion}
                        />
                      ))}

                      {/* Commit-specific comments whose anchor matched this line - see
                          commitSpecificMatches. Tagged with the commit they were made
                          against, since that's not otherwise visible in the cumulative
                          view. */}
                      {matchedCommitComments.map(({ item }) => {
                        const commitAt = commits.find((c) => c.sha === item.comment.commit_sha);
                        return (
                          <div key={item.comment.uuid} className="matched-commit-comment">
                            <div
                              className="thread-commit-badge"
                              title={`Commented while viewing ${commitAt?.message ?? item.comment.commit_sha}`}
                            >
                              <GitCommit size={12} />
                              <span className="commit-sha">
                                {commitAt?.shortSha ?? item.comment.commit_sha?.slice(0, 7)}
                              </span>
                              <span className="thread-commit-message">
                                {commitAt?.message ?? 'unknown commit'}
                              </span>
                              <CommentLink
                                prId={prId}
                                comment={item.comment}
                                onJumpToComment={onJumpToComment}
                              >
                                View in commit
                              </CommentLink>
                            </div>
                            <CollapsibleCommentThread
                              item={item}
                              editingComment={editingComment}
                              setEditingComment={setEditingComment}
                              editComment={editComment}
                              resolveComment={resolveComment}
                              deleteComment={deleteComment}
                              deleteReply={deleteReply}
                              replyingTo={replyingTo}
                              setReplyingTo={setReplyingTo}
                              replyContent={replyContent}
                              setReplyContent={setReplyContent}
                              addReply={addReply}
                              insertReplySuggestion={insertReplySuggestion}
                            />
                          </div>
                        );
                      })}

                      {/* New comment form - hidden mid-drag (see isSelectingComment) so
                          the range highlight can grow without the form's insertion
                          shifting rows out from under the pointer. */}
                      {!isSelectingComment &&
                        commentingAt?.file === file.path &&
                        commentingAt?.lineType === anchorLineType &&
                        commentingAt?.endLine === anchorLine && (
                          <NewCommentForm
                            commentingAt={commentingAt}
                            newComment={newComment}
                            setNewComment={setNewComment}
                            resolutionMode={resolutionMode}
                            setResolutionMode={setResolutionMode}
                            addComment={addComment}
                            setCommentingAt={setCommentingAt}
                            setLastClickedLine={setLastClickedLine}
                            seedSuggestionLines={seedSuggestionLines}
                          />
                        )}

                      {/* Expand down button at end of hunk */}
                      {isLastLineOfHunk && !line.startsWith('@@') && (
                        <>
                          {/* Show already expanded lines below */}
                          {expandedDownLines.map((expandedLine, i) => {
                            const lineNum = hunkNewEnd + i + 1;
                            return (
                              <div
                                key={`expanded-down-${i}`}
                                className="diff-line line-ctx expanded-context"
                              >
                                <span className="line-num line-num-old line-ctx">{lineNum}</span>
                                <span className="line-num line-num-new line-ctx">{lineNum}</span>
                                <span className="line-indicator line-ctx"> </span>
                                <span className="line-content line-ctx">
                                  <SyntaxLine
                                    code={expandedLine}
                                    language={getLanguage(file.path)}
                                  />
                                </span>
                              </div>
                            );
                          })}
                          {/* Expand down button - semicircle */}
                          {availableBelow > 0 && (
                            <div className="expand-context-divider inside-hunk">
                              <button
                                className="expand-context-btn expand-down"
                                onClick={() => {
                                  const start = hunkNewEnd + expandedDownCount + 1;
                                  const end = start + downStep - 1;
                                  fetchContext(file.path, start, end, expandDownKey);
                                }}
                                title={`Show ${downStep} more lines below`}
                              >
                                {loadingContext.has(expandDownKey) ? (
                                  <MoreHorizontal size={10} />
                                ) : (
                                  <Plus size={10} />
                                )}
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
                {shouldLimit && (
                  <div
                    style={{
                      padding: '1rem',
                      textAlign: 'center',
                      background: '#161b22',
                      borderTop: '1px solid #30363d',
                    }}
                  >
                    <button
                      onClick={() => setShowAllLines((prev) => new Set(prev).add(file.path))}
                      style={{
                        padding: '0.5rem 1rem',
                        background: '#21262d',
                        color: '#58a6ff',
                        border: '1px solid #30363d',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        fontSize: '0.875rem',
                      }}
                    >
                      Show all {diffLines.length} lines ({diffLines.length - MAX_LINES_DEFAULT}{' '}
                      more)
                    </button>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
}
