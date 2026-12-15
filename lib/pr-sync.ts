import { relocateComments } from './comment-relocation';
import { getLatestDiff, updatePRDiff, updatePRStatus, type PullRequest } from './database';
import { PullRequestStatus } from './enum';
import { getRefDiff, resolveRefSha } from './git';
import { sameChanges } from './patch-hash';

export interface RediffResult {
  revision: number;
  headCommit: string;
  baseCommit: string;
}

// Re-pull a PR's base...head diff into a new snapshot, refresh its commits and
// re-anchor its comments. Leaves the status alone - callers decide. The web
// counterpart of the CLI's `_rediff_pr`.
export function rediffPR(pr: PullRequest): RediffResult {
  const diff = getRefDiff(pr.repo_path, pr.base_ref, pr.head_ref);
  const headCommit = resolveRefSha(pr.repo_path, pr.head_ref);
  const baseCommit = resolveRefSha(pr.repo_path, pr.base_ref);

  const { revision, oldBaseCommit, oldHeadCommit } = updatePRDiff(
    pr.uuid,
    diff,
    headCommit,
    baseCommit,
  );
  relocateComments(pr.uuid, pr.repo_path, oldBaseCommit, oldHeadCommit, baseCommit, headCommit);
  return { revision, headCommit, baseCommit };
}

// The status a PR gets when it is updated from `beforeDiff` to `afterDiff`:
// an approval stays when the changes are the same (a rebase or a reworded
// commit message), and every other status goes back to pending for
// re-review.
export function statusAfterUpdate(
  status: PullRequestStatus,
  beforeDiff: string,
  afterDiff: string,
): PullRequestStatus {
  return status === PullRequestStatus.Approved && sameChanges(beforeDiff, afterDiff)
    ? PullRequestStatus.Approved
    : PullRequestStatus.Pending;
}

// Re-diff `pr` and keep its review status only if its changes came out the
// same - after its parent was closed as merged and it was rebased onto the
// base branch, its own commits usually make the same changes. Returns whether
// it was reset to pending. Mirrors the CLI's `rediffKeepingReview`.
export function rediffKeepingReview(pr: PullRequest): boolean {
  const before = getLatestDiff(pr.uuid) ?? '';
  rediffPR(pr);
  const after = getLatestDiff(pr.uuid) ?? '';
  if (sameChanges(before, after) || pr.status === PullRequestStatus.Pending) {
    return false;
  }
  updatePRStatus(pr.uuid, PullRequestStatus.Pending);
  return true;
}
