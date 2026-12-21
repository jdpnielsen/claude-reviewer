import type { CommentingAt, CommentWithReplies } from './types';
import { LineType } from '@/lib/enum';

export type DiffRowKind = 'add' | 'del' | 'ctx' | 'hunk';

// One line of a file's diff, with the line numbers the render shows for it.
export interface DiffRow {
  // Index into the file's diff lines.
  idx: number;
  line: string;
  kind: DiffRowKind;
  // The numbers shown in the old and new gutters; empty where a side has no
  // line (an added line has no old number, a hunk header neither).
  displayOld: string;
  displayNew: string;
  indicator: '+' | '-' | ' ';
  // The line a comment on this row is anchored to: the old-side number for a
  // removed line, the new-side number otherwise.
  anchorLine: number;
  anchorLineType: LineType;
  // Which hunk the row belongs to, counting from 0.
  hunkIndex: number;
  // The new-side line the row's hunk starts at, from its header.
  hunkStartLine: number;
  // The new-side line number reached at this row.
  currentLine: number;
  isLastLineOfHunk: boolean;
}

const HUNK_HEADER = /@@ -(\d+)(?:,\d+)? \+(\d+)/;

// Numbers each line of a file's diff the way the diff view shows it. A hunk
// header resets both sides' counters; a removed line advances only the old
// side, an added line only the new side, and a context line both.
export function buildDiffRows(diffLines: string[]): DiffRow[] {
  const hunkStarts: number[] = [];
  diffLines.forEach((line, idx) => {
    if (line.startsWith('@@')) hunkStarts.push(idx);
  });

  let oldLineNum = 0;
  let newLineNum = 0;
  let hunkIndex = -1;
  let hunkStartLine = 0;

  return diffLines.map((line, idx) => {
    let kind: DiffRowKind;
    let displayOld = '';
    let displayNew = '';
    let indicator: DiffRow['indicator'] = ' ';

    if (line.startsWith('@@')) {
      kind = 'hunk';
      hunkIndex++;
      const match = line.match(HUNK_HEADER);
      if (match) {
        oldLineNum = parseInt(match[1]) - 1;
        newLineNum = parseInt(match[2]) - 1;
        hunkStartLine = newLineNum + 1;
      }
    } else if (line.startsWith('+')) {
      kind = 'add';
      newLineNum++;
      displayNew = String(newLineNum);
      indicator = '+';
    } else if (line.startsWith('-')) {
      kind = 'del';
      oldLineNum++;
      displayOld = String(oldLineNum);
      indicator = '-';
    } else {
      kind = 'ctx';
      oldLineNum++;
      newLineNum++;
      displayOld = String(oldLineNum);
      displayNew = String(newLineNum);
    }

    const nextHunkIdx = hunkStarts[hunkIndex + 1];
    return {
      idx,
      line,
      kind,
      displayOld,
      displayNew,
      indicator,
      anchorLine: kind === 'del' ? oldLineNum : newLineNum,
      anchorLineType: kind === 'del' ? LineType.Old : LineType.New,
      hunkIndex,
      hunkStartLine,
      currentLine: newLineNum,
      isLastLineOfHunk:
        nextHunkIdx !== undefined ? idx === nextHunkIdx - 1 : idx === diffLines.length - 1,
    };
  });
}

// Whether a comment on `lineType` lines sits on the same side as `row`.
function onRowSide(row: DiffRow, lineType: LineType) {
  return row.kind === 'del' ? lineType === LineType.Old : lineType !== LineType.Old;
}

// The comments whose range ends at `row` - where their thread renders.
export function commentsEndingAt(row: DiffRow, comments: CommentWithReplies[]) {
  if (row.kind === 'hunk') return [];
  return comments.filter(
    (c) => onRowSide(row, c.comment.line_type) && row.anchorLine === c.comment.end_line_number,
  );
}

// Whether `row` falls within a saved comment's range, including the old-side
// paired range of a comment on a deleted+added line pair.
export function isInSavedCommentRange(row: DiffRow, comments: CommentWithReplies[]) {
  if (row.kind === 'hunk') return false;
  return comments.some(({ comment: c }) => {
    if (
      onRowSide(row, c.line_type) &&
      row.anchorLine >= c.line_number &&
      row.anchorLine <= c.end_line_number
    ) {
      return true;
    }
    return (
      row.kind === 'del' &&
      c.paired_line_number !== null &&
      c.paired_end_line_number !== null &&
      row.anchorLine >= c.paired_line_number &&
      row.anchorLine <= c.paired_end_line_number
    );
  });
}

// Whether `row` falls within the in-progress (not yet submitted) selection,
// including its paired range, if any.
export function isInPendingSelection(
  row: DiffRow,
  commentingAt: CommentingAt | null,
  filePath: string,
) {
  return (
    !!commentingAt &&
    commentingAt.file === filePath &&
    ((commentingAt.lineType === row.anchorLineType &&
      row.anchorLine >= commentingAt.startLine &&
      row.anchorLine <= commentingAt.endLine) ||
      (row.kind === 'del' &&
        commentingAt.pairedStartLine !== undefined &&
        commentingAt.pairedEndLine !== undefined &&
        row.anchorLine >= commentingAt.pairedStartLine &&
        row.anchorLine <= commentingAt.pairedEndLine))
  );
}

// The comments whose range ends on none of `rows`, so they have no row to
// render at.
export function commentsOffRows(rows: DiffRow[], comments: CommentWithReplies[]) {
  return comments.filter((c) => !rows.some((row) => commentsEndingAt(row, [c]).length > 0));
}
