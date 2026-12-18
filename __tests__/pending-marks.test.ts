import { describe, expect, test } from 'vitest';

import type { ReviewedMarkParams } from '@/app/prs/[id]/queries';
import type { PRData } from '@/app/prs/[id]/types';
import { applyPendingMarks } from '@/app/prs/[id]/utils';
import { ReviewedTarget, ReviewedVia } from '@/lib/enum';

const AT = '2026-12-18T12:00:00.000Z';
const OLD = '2026-12-01T12:00:00.000Z';

const state = (overrides: Partial<PRData> = {}) =>
  ({
    files: [{ path: 'a.ts' }, { path: 'b.ts' }],
    reviewedFiles: [],
    reviewedMessages: [],
    reviewedCommits: [],
    reviewedChanges: {},
    ...overrides,
  }) as unknown as PRData;

const fileMark = (file_path: string, commit_sha: string | null, extra = {}) => ({
  file_path,
  commit_sha,
  current: true,
  marked_at: OLD,
  ...extra,
});
const messageMark = (commit_sha: string) => ({ commit_sha, current: true, marked_at: OLD });

describe('applyPendingMarks', () => {
  test('returns the marks as they are when nothing is pending', () => {
    const data = state({ reviewedFiles: [fileMark('a.ts', null)] });
    expect(applyPendingMarks(data, [], null, AT).reviewedFiles).toBe(data.reviewedFiles);
  });

  test('adds a current mark for a marked file, replacing a stale one', () => {
    const data = state({ reviewedFiles: [fileMark('a.ts', 'c1', { current: false })] });
    const pending: ReviewedMarkParams[] = [
      { target: ReviewedTarget.File, filePath: 'a.ts', commitSha: 'c1', reviewed: true },
    ];
    expect(applyPendingMarks(data, pending, 'c1', AT).reviewedFiles).toEqual([
      { file_path: 'a.ts', commit_sha: 'c1', current: true, marked_at: AT },
    ]);
  });

  test("unmarking a file removes its marks in that diff, including one from its changes, and its changes' marks", () => {
    const data = state({
      reviewedFiles: [
        fileMark('a.ts', 'c1', { via: ReviewedVia.Changes }),
        fileMark('a.ts', null),
        fileMark('b.ts', 'c1'),
      ],
      reviewedChanges: { 'a.ts': [0, 1], 'b.ts': [0] },
    });
    const pending: ReviewedMarkParams[] = [
      { target: ReviewedTarget.File, filePath: 'a.ts', commitSha: 'c1', reviewed: false },
    ];
    const result = applyPendingMarks(data, pending, 'c1', AT);
    expect(result.reviewedFiles).toEqual([fileMark('a.ts', null), fileMark('b.ts', 'c1')]);
    expect(result.reviewedChanges).toEqual({ 'b.ts': [0] });
  });

  test('applies the pending marks in order', () => {
    const pending: ReviewedMarkParams[] = [
      { target: ReviewedTarget.Message, commitSha: 'c1', reviewed: true },
      { target: ReviewedTarget.Message, commitSha: 'c1', reviewed: false },
    ];
    expect(applyPendingMarks(state(), pending, 'c1', AT).reviewedMessages).toEqual([]);
  });

  test('the last file marked makes the displayed commit reviewed in full', () => {
    const data = state({
      reviewedFiles: [fileMark('a.ts', 'c1')],
      reviewedMessages: [messageMark('c1')],
    });
    const pending: ReviewedMarkParams[] = [
      { target: ReviewedTarget.File, filePath: 'b.ts', commitSha: 'c1', reviewed: true },
    ];
    expect(applyPendingMarks(data, pending, 'c1', AT).reviewedCommits).toEqual(['c1']);
  });

  test('marking a whole commit marks its message and every file in its diff', () => {
    const pending: ReviewedMarkParams[] = [
      {
        target: ReviewedTarget.Commit,
        commitSha: 'c1',
        filePaths: ['a.ts', 'b.ts'],
        reviewed: true,
      },
    ];
    const result = applyPendingMarks(state(), pending, 'c1', AT);
    expect(result.reviewedFiles.map((m) => [m.file_path, m.commit_sha])).toEqual([
      ['a.ts', 'c1'],
      ['b.ts', 'c1'],
    ]);
    expect(result.reviewedMessages).toEqual([{ commit_sha: 'c1', current: true, marked_at: AT }]);
    expect(result.reviewedCommits).toEqual(['c1']);
  });

  test("unmarking a whole commit removes its marks and leaves the other commits' alone", () => {
    const data = state({
      reviewedFiles: [fileMark('a.ts', 'c1'), fileMark('b.ts', 'c1'), fileMark('a.ts', 'c2')],
      reviewedMessages: [messageMark('c1'), messageMark('c2')],
      reviewedCommits: ['c1', 'c2'],
    });
    const pending: ReviewedMarkParams[] = [
      { target: ReviewedTarget.Commit, commitSha: 'c1', filePaths: [], reviewed: false },
    ];
    const result = applyPendingMarks(data, pending, 'c1', AT);
    expect(result.reviewedFiles).toEqual([fileMark('a.ts', 'c2')]);
    expect(result.reviewedMessages).toEqual([messageMark('c2')]);
    expect(result.reviewedCommits).toEqual(['c2']);
  });

  test('an unmark in a commit other than the displayed one removes it from reviewedCommits', () => {
    const data = state({ reviewedMessages: [messageMark('c2')], reviewedCommits: ['c2'] });
    const pending: ReviewedMarkParams[] = [
      { target: ReviewedTarget.Message, commitSha: 'c2', reviewed: false },
    ];
    expect(applyPendingMarks(data, pending, 'c1', AT).reviewedCommits).toEqual([]);
  });
});
