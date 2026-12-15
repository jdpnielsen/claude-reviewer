'use client';

import CollapsibleCommentThread from '../../comments/CollapsibleCommentThread';
import CommitTaggedThread from '../CommitTaggedThread';
import NewCommentForm from '../NewCommentForm';
import ContextLine from './ContextLine';
import DiffLine from './DiffLine';
import ExpandContextButton from './ExpandContextButton';
import ShowAllLinesButton from './ShowAllLinesButton';
import type { DiffRow } from '@/app/prs/[id]/diff-rows';
import {
  buildDiffRows,
  commentsEndingAt,
  isInPendingSelection,
  isInSavedCommentRange,
} from '@/app/prs/[id]/diff-rows';
import type { CommentDraft } from '@/app/prs/[id]/hooks/useCommentDraft';
import type { ContextLines } from '@/app/prs/[id]/hooks/useContextLines';
import type { Comment, CommentWithReplies, CommitInfo } from '@/app/prs/[id]/types';
import type { AnchorMatch } from '@/app/prs/[id]/utils';
import {
  contextCacheKey,
  getCrossSideRange,
  getRangeTextFromDiff,
  linesAvailableAbove,
  linesAvailableBelow,
  MAX_LINES_DEFAULT,
  parseHunkRanges,
} from '@/app/prs/[id]/utils';
import { LineType } from '@/lib/enum';
import { getLanguage } from '@/lib/syntax';

const EXPAND_STEP = 10;

interface DiffLinesProps {
  filePath: string;
  diffLines: string[];
  // A deleted file has no new-side content at all, so there is nothing to
  // expand into in either direction.
  canExpand: boolean;
  fileComments: CommentWithReplies[];
  // Commit-specific comments whose anchor matched a line of this diff - see
  // findAnchorMatchInDiff.
  matchedCommitComments: { item: CommentWithReplies; match: AnchorMatch }[];
  commits: CommitInfo[];
  // The commit whose diff is rendered, or null for the cumulative diff.
  // Scopes context lines to the right revision - see contextCacheKey.
  displayedCommitSha: string | null;
  contextLines: ContextLines;
  draft: CommentDraft;
  addComment: () => void;
  prId: string;
  onJumpToComment: (comment: Comment) => void;
}

// The lines of a file's diff, with the comment threads, the comment form and
// the context-expanding controls between them.
export default function DiffLines({
  filePath,
  diffLines,
  canExpand,
  fileComments,
  matchedCommitComments,
  commits,
  displayedCommitSha,
  contextLines,
  draft,
  addComment,
  prId,
  onJumpToComment,
}: DiffLinesProps) {
  const language = getLanguage(filePath);
  const rows = buildDiffRows(diffLines);
  // Which new-side lines each hunk covers, so each one's expand controls can
  // be bounded by its neighbours - see linesAvailableAbove/Below.
  const hunkRanges = parseHunkRanges(diffLines);
  const { commentingAt, lastClickedLine } = draft;

  const isLargeDiff = diffLines.length > MAX_LINES_DEFAULT;
  const shouldLimit = isLargeDiff && !contextLines.showsAllLines(filePath);
  const rowsToRender = shouldLimit ? rows.slice(0, MAX_LINES_DEFAULT) : rows;

  const seedSuggestionLines =
    commentingAt?.file === filePath
      ? getRangeTextFromDiff(
          diffLines,
          commentingAt.startLine,
          commentingAt.endLine,
          commentingAt.lineType,
        )
      : [];

  // Extends the in-progress comment range from the current shift-click/drag
  // anchor (lastClickedLine) to `row`, mirroring GitHub's line-range
  // selection - either a same-side range, or (for an adjacent deleted+added
  // pair) a cross-side one. Returns false if the row can't extend the anchor
  // at all (different file/hunk, or a non-adjacent cross-side jump), so the
  // caller can fall back to starting a fresh single-line selection.
  // Deliberately never updates lastClickedLine itself, so repeated
  // shift-clicks and a continued drag keep extending from the original anchor
  // rather than a moving one.
  const extendCommentRange = (row: DiffRow): boolean => {
    if (
      !lastClickedLine ||
      lastClickedLine.file !== filePath ||
      lastClickedLine.hunkIndex !== row.hunkIndex
    ) {
      return false;
    }
    if (lastClickedLine.lineType === row.anchorLineType) {
      draft.setCommentingAt({
        file: filePath,
        startLine: Math.min(lastClickedLine.line, row.anchorLine),
        endLine: Math.max(lastClickedLine.line, row.anchorLine),
        lineType: row.anchorLineType,
      });
      return true;
    }
    // A cross-side link only becomes one comment when it lands in the same
    // contiguous deleted+added block as the anchor - see getCrossSideRange.
    const crossSideRange = getCrossSideRange(diffLines, lastClickedLine.rowIdx, row.idx);
    if (!crossSideRange) return false;
    draft.setCommentingAt({
      file: filePath,
      startLine: crossSideRange.newStart,
      endLine: crossSideRange.newEnd,
      lineType: LineType.New,
      pairedStartLine: crossSideRange.oldStart,
      pairedEndLine: crossSideRange.oldEnd,
    });
    return true;
  };

  const startComment = (row: DiffRow) => {
    draft.openLineComment({
      file: filePath,
      startLine: row.anchorLine,
      endLine: row.anchorLine,
      lineType: row.anchorLineType,
    });
    draft.setLastClickedLine({
      file: filePath,
      hunkIndex: row.hunkIndex,
      line: row.anchorLine,
      lineType: row.anchorLineType,
      rowIdx: row.idx,
    });
  };

  return (
    <div className="diff-content">
      {rowsToRender.map((row) => {
        const isHunk = row.kind === 'hunk';

        // Context expansion keys - scoped to the commit on screen, since the
        // same hunk index means different lines in a different diff.
        const expandUpKey = contextCacheKey(displayedCommitSha, filePath, row.hunkIndex, 'up');
        const expandDownKey = contextCacheKey(displayedCommitSha, filePath, row.hunkIndex, 'down');
        const expandedUpLines = contextLines.expandedContext.get(expandUpKey) || [];
        const expandedDownLines = contextLines.expandedContext.get(expandDownKey) || [];

        // Unseen lines left in the gap on either side of this hunk. Zero
        // hides the control: a button that fetches nothing reads as "there's
        // more here" and, at the end of a file, never goes away no matter how
        // often it's pressed.
        const availableAbove = canExpand
          ? linesAvailableAbove(hunkRanges, row.hunkIndex, expandedUpLines.length)
          : 0;
        const availableBelow = canExpand
          ? linesAvailableBelow(
              hunkRanges,
              row.hunkIndex,
              expandedDownLines.length,
              contextLines.fileLineCount(filePath),
            )
          : 0;
        const upStep = Math.min(EXPAND_STEP, availableAbove);
        const downStep = Math.min(EXPAND_STEP, availableBelow);
        const hunkNewStart = hunkRanges[row.hunkIndex]?.newStart ?? row.hunkStartLine;
        // The header's own end rather than the running line number: any row
        // the walk miscounts as context drifts that number past the hunk, and
        // expanding from there asks for a range that linesAvailableBelow -
        // which trusts the header - has already ruled out. Those two
        // disagreeing is what left the control fetching nothing yet never
        // running out of lines to offer.
        const hunkNewEnd = hunkRanges[row.hunkIndex]?.newEnd ?? row.currentLine;

        const matchedHere = isHunk
          ? []
          : matchedCommitComments.filter(
              ({ match }) =>
                match.anchorLine === row.anchorLine && match.lineType === row.anchorLineType,
            );

        return (
          <div key={row.idx} data-row-idx={row.idx}>
            {/* Hide @@ header, just show expand buttons */}
            {!isHunk && (
              <DiffLine
                row={row}
                language={language}
                highlight={
                  isInPendingSelection(row, commentingAt, filePath)
                    ? 'selecting'
                    : isInSavedCommentRange(row, fileComments)
                      ? 'commented'
                      : null
                }
                onGutterKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    startComment(row);
                  }
                }}
                onGutterMouseDown={(e) => {
                  if (e.button !== 0) return;
                  // Blocks native text-selection-drag from starting here, so
                  // a drag across gutter rows is unambiguously a range
                  // selection.
                  e.preventDefault();
                  // Suppresses the comment form until mouseup - see
                  // CommentDraft.isSelectingComment.
                  draft.setIsSelectingComment(true);
                  if (e.shiftKey && extendCommentRange(row)) return;
                  startComment(row);
                }}
                onGutterMouseEnter={(e) => {
                  // A drag (left button held while entering a new row)
                  // extends the selection exactly like a shift-click onto this
                  // row. A row that can't extend the anchor just leaves the
                  // drag stalled at the last valid range, rather than
                  // resetting it.
                  if (e.buttons === 1) extendCommentRange(row);
                }}
              />
            )}

            {/* Expand up button - inside hunk, right after @@ header */}
            {isHunk && availableAbove > 0 && (
              <ExpandContextButton
                direction="up"
                step={upStep}
                loading={contextLines.loadingContext.has(expandUpKey)}
                onClick={() => {
                  const end = hunkNewStart - expandedUpLines.length - 1;
                  const start = Math.max(1, end - upStep + 1);
                  contextLines.fetchContext(filePath, start, end, expandUpKey);
                }}
              />
            )}

            {/* Already expanded lines above (after @@ header) */}
            {isHunk &&
              expandedUpLines.map((code, i) => (
                <ContextLine
                  key={`expanded-up-${i}`}
                  lineNum={row.hunkStartLine - expandedUpLines.length + i}
                  code={code}
                  language={language}
                />
              ))}

            {/* Threads whose range ends at this row */}
            {commentsEndingAt(row, fileComments).map((item) => (
              <CollapsibleCommentThread key={item.comment.uuid} item={item} />
            ))}

            {/* Commit-specific comments whose anchor matched this line,
                tagged with the commit they were made against since that's not
                otherwise visible in the cumulative view. */}
            {matchedHere.map(({ item }) => (
              <CommitTaggedThread
                key={item.comment.uuid}
                item={item}
                commits={commits}
                prId={prId}
                onJumpToComment={onJumpToComment}
                placement="matched"
              />
            ))}

            {/* New comment form - hidden mid-drag (see isSelectingComment) so
                the range highlight can grow without the form's insertion
                shifting rows out from under the pointer. */}
            {!draft.isSelectingComment &&
              commentingAt?.file === filePath &&
              commentingAt.lineType === row.anchorLineType &&
              commentingAt.endLine === row.anchorLine && (
                <NewCommentForm
                  commentingAt={commentingAt}
                  newComment={draft.newComment}
                  setNewComment={draft.setNewComment}
                  resolutionMode={draft.resolutionMode}
                  setResolutionMode={draft.setResolutionMode}
                  addComment={addComment}
                  onCancel={draft.closeLineComment}
                  seedSuggestionLines={seedSuggestionLines}
                />
              )}

            {/* Expanded lines and the expand-down button at the end of a hunk */}
            {row.isLastLineOfHunk && !isHunk && (
              <>
                {expandedDownLines.map((code, i) => (
                  <ContextLine
                    key={`expanded-down-${i}`}
                    lineNum={hunkNewEnd + i + 1}
                    code={code}
                    language={language}
                  />
                ))}
                {availableBelow > 0 && (
                  <ExpandContextButton
                    direction="down"
                    step={downStep}
                    loading={contextLines.loadingContext.has(expandDownKey)}
                    onClick={() => {
                      const start = hunkNewEnd + expandedDownLines.length + 1;
                      const end = start + downStep - 1;
                      contextLines.fetchContext(filePath, start, end, expandDownKey);
                    }}
                  />
                )}
              </>
            )}
          </div>
        );
      })}
      {shouldLimit && (
        <ShowAllLinesButton
          total={diffLines.length}
          hidden={diffLines.length - MAX_LINES_DEFAULT}
          onClick={() => contextLines.showAllLines(filePath)}
        />
      )}
    </div>
  );
}
