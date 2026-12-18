// Which changes in a PR's files are marked reviewed, and marking or
// unmarking them. A change is reviewed when it was marked on its own (the
// reviewed_changes table) or is in the diff a reviewed-file mark was made on,
// whichever commit the mark is scoped to. After a rebase or a new revision,
// every change that is the same stays reviewed, while a mark whose file
// changed is no longer current.

import {
  getReviewedChanges,
  getReviewedFiles,
  updateReviewedChanges,
  type ReviewedChangesUpdate,
  type ReviewedChange,
  type PullRequest,
  type ReviewedFile,
} from './database';
import type { DiffFileSection } from './diff';
import { changeKey, diffChangeKeys, diffChanges } from './diff-changes';
import { markChange } from './reviewed-marks';

/** The keys of each file's reviewed changes, by file path. */
export function reviewedChangeKeys(
  changes: ReviewedChange[],
  marks: ReviewedFile[],
): Map<string, Set<string>> {
  const keys = new Map<string, Set<string>>();
  const add = (filePath: string, key: string) => {
    let set = keys.get(filePath);
    if (!set) keys.set(filePath, (set = new Set()));
    set.add(key);
  };
  for (const row of changes) add(row.file_path, changeKey(row.change));
  for (const mark of marks) {
    if (mark.diff) for (const key of diffChangeKeys(mark.diff)) add(mark.file_path, key);
  }
  return keys;
}

/**
 * For each file in `sections` with a reviewed change, the indexes (as
 * diffChanges counts them) of its reviewed changes. Every change of a file in
 * `markedPaths`, those with a current mark in the diff shown, is reviewed.
 */
export function reviewedChangeIndexes(
  sections: DiffFileSection[],
  keys: Map<string, Set<string>>,
  markedPaths: Set<string>,
): Record<string, number[]> {
  const indexes: Record<string, number[]> = {};
  for (const { info, hunkLines } of sections) {
    const changes = diffChanges(hunkLines);
    const fileKeys = keys.get(info.path);
    const reviewed = changes.flatMap((change, i) =>
      markedPaths.has(info.path) || fileKeys?.has(changeKey(change.text)) ? [i] : [],
    );
    if (reviewed.length > 0) indexes[info.path] = reviewed;
  }
  return indexes;
}

/** The changes of `filePath` in the diff a mark scoped to `commitSha` is made on. */
function scopeChanges(pr: PullRequest, filePath: string, commitSha: string | null): string[] {
  const change = markChange(pr.repo_path, pr.base_commit, pr.head_commit, commitSha, filePath);
  if (!change) return [];
  const lines = change.diff.split('\n');
  const firstHunk = lines.findIndex((l) => l.startsWith('@@'));
  return firstHunk < 0 ? [] : diffChanges(lines.slice(firstHunk)).map((c) => c.text);
}

/**
 * Whether `filePath` has changes scoped to `commitSha` (or the whole PR when
 * that is null) and every one of them is in `keys`, its reviewed changes.
 */
export function allChangesReviewed(
  pr: PullRequest,
  filePath: string,
  commitSha: string | null,
  keys: Set<string> | undefined,
): boolean {
  if (!keys) return false;
  const changes = scopeChanges(pr, filePath, commitSha);
  return changes.length > 0 && changes.every((text) => keys.has(changeKey(text)));
}

/**
 * Mark one change of `filePath` reviewed, as shown scoped to `commitSha` (or the
 * whole PR when that is null). Returns false when that diff has no such change.
 */
export function markChangeReviewed(
  pr: PullRequest,
  filePath: string,
  commitSha: string | null,
  change: string,
): boolean {
  const key = changeKey(change);
  const text = scopeChanges(pr, filePath, commitSha).find((c) => changeKey(c) === key);
  if (text === undefined) return false;
  updateReviewedChanges(pr.uuid, {
    removeChanges: [],
    removeMarks: [],
    addChanges: [{ filePath, change: text }],
  });
  return true;
}

/**
 * Unmark the changes of `filePath` with the given keys, as
 * shown scoped to `commitSha` (or the whole PR when that is null). A mark
 * whose diff has one of them is removed, and its other changes stay reviewed
 * on their own. A mark in that scope made before the diff was stored with
 * each mark covers the file's whole diff there, so it is removed too, keeping
 * the scope's other changes reviewed. Returns how many change and file marks
 * were removed.
 */
export function unmarkChangesReviewed(
  pr: PullRequest,
  filePath: string,
  commitSha: string | null,
  keys: Set<string>,
): number {
  const update: ReviewedChangesUpdate = { removeChanges: [], removeMarks: [], addChanges: [] };
  const keep = (texts: string[]) => {
    for (const text of texts) {
      if (!keys.has(changeKey(text))) update.addChanges.push({ filePath, change: text });
    }
  };

  for (const row of getReviewedChanges(pr.uuid)) {
    if (row.file_path === filePath && keys.has(changeKey(row.change))) {
      update.removeChanges.push(row.id);
    }
  }
  for (const mark of getReviewedFiles(pr.uuid)) {
    if (mark.file_path !== filePath) continue;
    const target = { filePath, commitSha: mark.commit_sha };
    if (mark.diff) {
      const lines = mark.diff.split('\n');
      const firstHunk = lines.findIndex((l) => l.startsWith('@@'));
      const texts = firstHunk < 0 ? [] : diffChanges(lines.slice(firstHunk)).map((c) => c.text);
      if (texts.some((text) => keys.has(changeKey(text)))) {
        update.removeMarks.push(target);
        keep(texts);
      }
    } else if (mark.commit_sha === commitSha) {
      update.removeMarks.push(target);
      keep(scopeChanges(pr, filePath, commitSha));
    }
  }

  updateReviewedChanges(pr.uuid, update);
  return update.removeChanges.length + update.removeMarks.length;
}

/** The keys of every change of `filePath` scoped to `commitSha`, for unmarking them all. */
export function scopeChangeKeys(
  pr: PullRequest,
  filePath: string,
  commitSha: string | null,
): Set<string> {
  return new Set(scopeChanges(pr, filePath, commitSha).map(changeKey));
}
