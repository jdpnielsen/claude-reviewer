import { describe, expect, it } from 'vitest';

import {
  buildDiffRows,
  commentsEndingAt,
  isInPendingSelection,
  isInSavedCommentRange,
} from '../app/prs/[id]/diff-rows';
import type { Comment, CommentWithReplies } from '../app/prs/[id]/types';
import { LineType } from '../lib/enum';

const diffLines = [
  '@@ -1,4 +1,4 @@',
  ' function total(items) {',
  '-  return items.length;',
  '+  return items.reduce((sum, i) => sum + i.price, 0);',
  ' }',
  '@@ -20,2 +20,3 @@',
  ' export { total };',
  '+export { discount };',
];

const comment = (fields: Partial<Comment>): CommentWithReplies => ({
  comment: {
    line_type: LineType.New,
    line_number: 1,
    end_line_number: 1,
    paired_line_number: null,
    paired_end_line_number: null,
    ...fields,
  } as Comment,
  replies: [],
});

describe('buildDiffRows', () => {
  const rows = buildDiffRows(diffLines);

  it('numbers each side from the hunk header', () => {
    expect(rows.map((r) => [r.kind, r.displayOld, r.displayNew])).toEqual([
      ['hunk', '', ''],
      ['ctx', '1', '1'],
      ['del', '2', ''],
      ['add', '', '2'],
      ['ctx', '3', '3'],
      ['hunk', '', ''],
      ['ctx', '20', '20'],
      ['add', '', '21'],
    ]);
  });

  it('anchors a removed line on the old side and the rest on the new side', () => {
    expect(rows[2]).toMatchObject({ anchorLine: 2, anchorLineType: LineType.Old });
    expect(rows[3]).toMatchObject({ anchorLine: 2, anchorLineType: LineType.New });
  });

  it('tracks each row’s hunk', () => {
    expect(rows.map((r) => r.hunkIndex)).toEqual([0, 0, 0, 0, 0, 1, 1, 1]);
    expect(rows[4].hunkStartLine).toBe(1);
    expect(rows[7].hunkStartLine).toBe(20);
    expect(rows.filter((r) => r.isLastLineOfHunk).map((r) => r.idx)).toEqual([4, 7]);
  });
});

describe('commentsEndingAt', () => {
  const rows = buildDiffRows(diffLines);

  it('matches the row on the comment’s side where its range ends', () => {
    const onNew = comment({ line_number: 1, end_line_number: 2 });
    const onOld = comment({ line_type: LineType.Old, line_number: 2, end_line_number: 2 });
    expect(commentsEndingAt(rows[3], [onNew, onOld])).toEqual([onNew]);
    expect(commentsEndingAt(rows[2], [onNew, onOld])).toEqual([onOld]);
    expect(commentsEndingAt(rows[0], [onNew, onOld])).toEqual([]);
  });
});

describe('isInSavedCommentRange', () => {
  const rows = buildDiffRows(diffLines);

  it('includes rows within the range on the comment’s side', () => {
    const c = comment({ line_number: 2, end_line_number: 3 });
    expect(rows.map((r) => isInSavedCommentRange(r, [c]))).toEqual([
      false,
      false,
      false,
      true,
      true,
      false,
      false,
      false,
    ]);
  });

  it('includes removed lines in the paired range', () => {
    const c = comment({
      line_number: 2,
      end_line_number: 2,
      paired_line_number: 2,
      paired_end_line_number: 2,
    });
    expect(isInSavedCommentRange(rows[2], [c])).toBe(true);
  });
});

describe('isInPendingSelection', () => {
  const rows = buildDiffRows(diffLines);
  const selection = {
    file: 'lib/total.ts',
    startLine: 2,
    endLine: 3,
    lineType: LineType.New,
    pairedStartLine: 2,
    pairedEndLine: 2,
  };

  it('includes rows in the selection and its paired range', () => {
    expect(rows.map((r) => isInPendingSelection(r, selection, 'lib/total.ts'))).toEqual([
      false,
      false,
      true,
      true,
      true,
      false,
      false,
      false,
    ]);
  });

  it('excludes rows of another file', () => {
    expect(isInPendingSelection(rows[3], selection, 'lib/other.ts')).toBe(false);
    expect(isInPendingSelection(rows[3], null, 'lib/total.ts')).toBe(false);
  });
});
