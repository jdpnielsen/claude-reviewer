import { getPRByUuid, updatePRBaseRef, updatePRStatus, type PullRequest } from './database';
import { PullRequestStatus } from './enum';
import {
  checkoutRef,
  currentRef,
  deleteBranch,
  forkPoint,
  hasUncommittedChanges,
  isAncestor,
  isRepoAvailable,
  rebaseOnto,
  resolveRefSha,
  worktreeForBranch,
} from './git';
import { rediffKeepingReview } from './pr-sync';
import { shortSha } from './short-sha';
import { getChildren, isStale } from './stack';

// Thrown when a close can't go ahead; `status` is the HTTP status to return.
// The PR is left open.
export class ClosePRError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

// Close `pr` - recorded as merged elsewhere (e.g. on GitHub) when `merged`,
// otherwise as abandoned. The web counterpart of the CLI's `close`.
//
// PRs stacked directly on it are retargeted at its base branch. When merged,
// each is also rebased onto that branch, leaving out this PR's commits, and
// the PRs stacked above it are restacked. A rebase that fails stops the close
// with a ClosePRError and leaves the PR open; children already moved stay
// moved, so closing again picks up where this stopped.
//
// With `removeBranch`, the PR's local branch is deleted afterwards, unless it
// has commits past the PR's recorded head or is checked out in a worktree -
// `branchKept` then says why and what to do instead. The PR is closed either
// way.
//
// `messages` has a line per stacked PR it moved, and one for a deleted branch.
export function closePR(
  pr: PullRequest,
  merged: boolean,
  removeBranch = false,
): { messages: string[]; branchKept: string | null } {
  const children = getChildren(pr);
  const messages: string[] = [];

  if (children.length > 0) {
    if (!isRepoAvailable(pr.repo_path)) {
      // Nothing to rebase or re-diff without the checkout.
      for (const child of children) {
        updatePRBaseRef(child.uuid, pr.base_ref);
        messages.push(`Retargeted PR #${child.uuid} onto ${pr.base_ref}`);
      }
    } else if (merged) {
      messages.push(...rebaseChildrenOntoBase(pr, children));
    } else {
      for (const child of children) {
        updatePRBaseRef(child.uuid, pr.base_ref);
        const reset = rediffKeepingReview({ ...child, base_ref: pr.base_ref });
        messages.push(
          `Retargeted PR #${child.uuid} onto ${pr.base_ref}` +
            (reset ? ' (diff changed - reset to pending)' : ''),
        );
      }
    }
  }

  updatePRStatus(pr.uuid, merged ? PullRequestStatus.Merged : PullRequestStatus.Closed);

  let branchKept: string | null = null;
  if (removeBranch) {
    const result = deletePRBranch(pr);
    if (result.deleted) messages.push(result.message);
    else branchKept = result.message;
  }
  return { messages, branchKept };
}

// Delete a closed PR's local branch. Mirrors the CLI's `_delete_pr_branch`,
// without its `--force`.
function deletePRBranch(pr: PullRequest): { deleted: boolean; message: string } {
  const branch = pr.head_ref;
  if (!isRepoAvailable(pr.repo_path)) {
    return {
      deleted: false,
      message: `Kept branch ${branch}: the checkout at ${pr.repo_path} no longer exists.`,
    };
  }

  let tip: string;
  try {
    tip = resolveRefSha(pr.repo_path, `refs/heads/${branch}`);
  } catch {
    return { deleted: true, message: `Branch ${branch} is already deleted` };
  }

  if (pr.head_commit && tip !== pr.head_commit) {
    return {
      deleted: false,
      message:
        `Kept branch ${branch}: its tip ${shortSha(tip)} isn't the PR's head ` +
        `${shortSha(pr.head_commit)}, so it has commits the review never included. Run ` +
        `\`claude-reviewer close ${pr.uuid} --delete-branch --force\` to delete it anyway.`,
    };
  }

  const worktree = worktreeForBranch(pr.repo_path, branch);
  if (worktree) {
    const how = worktree.isMain
      ? 'check out another branch there'
      : `remove that worktree (\`git worktree remove ${worktree.path}\`)`;
    return {
      deleted: false,
      message:
        `Kept branch ${branch}: it's checked out at ${worktree.path}. To delete it, ${how}, ` +
        `then run \`git branch -D ${branch}\`.`,
    };
  }

  const result = deleteBranch(pr.repo_path, branch);
  if (!result.success) {
    return { deleted: false, message: `Couldn't delete branch ${branch}: ${result.message}` };
  }
  return { deleted: true, message: `Deleted branch ${branch} (was ${shortSha(tip)})` };
}

// The commit to cut `child` at when moving it off `parent`: the parent tip it
// was cut from, so only the child's own commits replay. Mirrors the CLI's
// `_restack_upstream`.
function restackUpstream(parent: PullRequest, child: PullRequest): string | null {
  if (child.base_commit && isAncestor(child.repo_path, child.base_commit, child.head_ref)) {
    return child.base_commit;
  }
  return forkPoint(child.repo_path, parent.head_ref, child.head_ref);
}

function rebaseChildrenOntoBase(pr: PullRequest, children: PullRequest[]): string[] {
  const repo = pr.repo_path;
  if (hasUncommittedChanges(repo)) {
    throw new ClosePRError(
      `Repository has uncommitted changes. Commit or stash them first - the PRs stacked on this ` +
        `one are rebased onto ${pr.base_ref}.`,
      409,
    );
  }

  const messages: string[] = [];
  const originalRef = currentRef(repo);
  try {
    for (const child of children) {
      moveOnto(
        pr,
        child,
        pr.base_ref,
        `\`claude-reviewer update ${child.uuid} --base ${pr.base_ref}\`, then close this PR again`,
      );
      updatePRBaseRef(child.uuid, pr.base_ref);
      const reset = rediffKeepingReview({ ...child, base_ref: pr.base_ref });
      messages.push(
        `Rebased PR #${child.uuid} onto ${pr.base_ref}` +
          (reset ? ' (diff changed - reset to pending)' : ''),
      );
      messages.push(...restackAbove(getPRByUuid(child.uuid)!));
    }
  } finally {
    checkoutRef(repo, originalRef);
  }
  return messages;
}

// Rebase every stale PR stacked above `pr` onto its parent's current branch,
// top-down. Mirrors the CLI's `_restack_above`.
function restackAbove(pr: PullRequest): string[] {
  const messages: string[] = [];
  const queue = [pr];
  while (queue.length > 0) {
    const parent = queue.shift()!;
    for (const child of getChildren(parent)) {
      if (isStale(parent.repo_path, parent.head_ref, child.head_ref)) {
        moveOnto(
          parent,
          child,
          parent.head_ref,
          `\`claude-reviewer restack ${parent.uuid}\`, then close this PR again`,
        );
        const reset = rediffKeepingReview(child);
        messages.push(
          `Restacked PR #${child.uuid} onto ${parent.head_ref}` +
            (reset ? ' (diff changed - reset to pending)' : ''),
        );
      }
      queue.push(getPRByUuid(child.uuid)!);
    }
  }
  return messages;
}

// Rebase `child` off `parent` onto `newBase`, or throw a ClosePRError saying
// how to finish by hand; `followUp` is what to run once that's done.
function moveOnto(
  parent: PullRequest,
  child: PullRequest,
  newBase: string,
  followUp: string,
): void {
  const upstream = restackUpstream(parent, child);
  if (!upstream) {
    throw new ClosePRError(
      `Couldn't tell where PR #${child.uuid} (${child.head_ref}) was cut from ${parent.head_ref}. ` +
        `Rebase it onto ${newBase} by hand, then run ${followUp}.`,
      409,
    );
  }
  const result = rebaseOnto(child.repo_path, newBase, upstream, child.head_ref);
  if (!result.success) {
    throw new ClosePRError(
      `Rebasing PR #${child.uuid} (${child.head_ref}) onto ${newBase} failed, so it was left as ` +
        `it was. Resolve it with \`git rebase --onto ${newBase} ${upstream.slice(0, 12)} ` +
        `${child.head_ref}\`, then run ${followUp}.\n${result.message}`,
      409,
    );
  }
}
