// What changed in a PR since its last approval, for deciding whether a reset
// approval (after a rebase or another update) can be re-applied.

import { getLatestReview, getLatestSnapshot, getReviewedSnapshot, type Review } from './database';
import { splitDiffFiles, type DiffFileSection } from './diff';
import { ReviewAction } from './enum';
import { filePatchHashes } from './patch-hash';

/** One file's part of a diff, as unified diff text. */
export interface FileDiff {
  path: string;
  diff: string;
}

export interface ApprovalComparison {
  approval: Review;
  approvedRevision: number;
  currentRevision: number;
  /** Files whose changes are the same as when the PR was approved. */
  same: string[];
  /** Files whose changes differ: their diff then and now. */
  changed: { path: string; approved: string; current: string }[];
  /** Files the PR changes now but didn't when it was approved. */
  added: FileDiff[];
  /** Files the PR changed when it was approved but doesn't now. */
  removed: FileDiff[];
}

function sectionText(section: DiffFileSection): string {
  const { info, header, hunkLines } = section;
  const lines = [
    `diff --git a/${info.oldPath ?? info.path} b/${info.path}`,
    ...header,
    ...hunkLines,
  ];
  return lines.join('\n').trimEnd();
}

function sectionsByPath(diff: string): Map<string, string> {
  return new Map(splitDiffFiles(diff).map((s) => [s.info.path, sectionText(s)]));
}

/**
 * Compare the diff the PR's latest review approved with its current diff,
 * file by file, the way `sameChanges` compares them. Throws when the latest
 * review is not an approval: there is no approval to re-apply, or a later
 * review requested changes.
 */
export function compareSinceApproval(prUuid: string): ApprovalComparison {
  const approval = getLatestReview(prUuid);
  if (!approval) throw new Error('This PR has never been approved');
  if (approval.action !== ReviewAction.Approve) {
    throw new Error('The latest review requested changes - there is no approval to re-apply');
  }
  const approved = getReviewedSnapshot(prUuid, approval);
  const current = getLatestSnapshot(prUuid);
  if (!approved || !current) throw new Error('This PR has no diff');

  const approvedHashes = filePatchHashes(approved.diff_content, true);
  const currentHashes = filePatchHashes(current.diff_content, true);
  const approvedText = sectionsByPath(approved.diff_content);
  const currentText = sectionsByPath(current.diff_content);

  const comparison: ApprovalComparison = {
    approval,
    approvedRevision: approved.revision,
    currentRevision: current.revision,
    same: [],
    changed: [],
    added: [],
    removed: [],
  };
  for (const [path, hash] of currentHashes) {
    const before = approvedHashes.get(path);
    if (before === undefined) {
      comparison.added.push({ path, diff: currentText.get(path) ?? '' });
    } else if (before === hash) {
      comparison.same.push(path);
    } else {
      comparison.changed.push({
        path,
        approved: approvedText.get(path) ?? '',
        current: currentText.get(path) ?? '',
      });
    }
  }
  for (const path of approvedHashes.keys()) {
    if (!currentHashes.has(path)) {
      comparison.removed.push({ path, diff: approvedText.get(path) ?? '' });
    }
  }
  return comparison;
}
