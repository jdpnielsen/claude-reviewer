import { getPRByUuid, listOpenPRs, type PullRequest } from './database';
import { getPushStatus, isAncestor, listCommits } from './git';
import type { PushInfo } from './push-status';
import { findChildren, findParent, isOpenStatus } from './stack-grouping';

// Server-side stack derivation - see lib/stack-grouping.ts for the rule.

export type StackEntry = {
  uuid: string;
  title: string;
  status: PullRequest['status'];
  head_ref: string;
  base_ref: string;
  depth: number;
  // Whether this PR's parent has moved on since it was cut (the parent's tip
  // isn't an ancestor of this PR's head) - `claude-reviewer restack` fixes it.
  // Always false for the root.
  stale: boolean;
  // How the PR's branch compares with its remote-tracking branch, or null
  // when getStack's `push` option is false.
  push: PushInfo | null;
};

export type StackOptions = {
  // Run git per entry for `stale`. Pass false when the repo may be
  // unavailable. Defaults to true.
  checkStale?: boolean;
  // Run git per entry for `push`. Defaults to `checkStale`.
  push?: boolean;
};

export function getParent(pr: PullRequest): PullRequest | null {
  if (!isOpenStatus(pr.status)) return null;
  return findParent(pr, listOpenPRs(pr.repo_path));
}

export function getChildren(pr: PullRequest): PullRequest[] {
  if (!isOpenStatus(pr.status)) return [];
  return findChildren(pr, listOpenPRs(pr.repo_path));
}

export function isStale(repoPath: string, parentRef: string, childRef: string): boolean {
  return !isAncestor(repoPath, parentRef, childRef);
}

// The whole stack `pr` belongs to, flattened depth-first from its root, or
// null when it isn't stacked (a closed/merged PR never is).
export function getStack(
  pr: PullRequest,
  { checkStale = true, push = checkStale }: StackOptions = {},
): StackEntry[] | null {
  if (!isOpenStatus(pr.status)) return null;
  const open = listOpenPRs(pr.repo_path);

  let root = pr;
  const climbed = new Set([root.uuid]);
  for (let parent = findParent(root, open); parent; parent = findParent(root, open)) {
    if (climbed.has(parent.uuid)) break;
    climbed.add(parent.uuid);
    root = parent;
  }

  const entries: StackEntry[] = [];
  const visited = new Set<string>();
  const visit = (node: PullRequest, parent: PullRequest | null, depth: number) => {
    if (visited.has(node.uuid)) return;
    visited.add(node.uuid);
    entries.push({
      uuid: node.uuid,
      title: node.title,
      status: node.status,
      head_ref: node.head_ref,
      base_ref: node.base_ref,
      depth,
      stale: checkStale && parent !== null && isStale(pr.repo_path, parent.head_ref, node.head_ref),
      push: push ? getPushStatus(pr.repo_path, node.head_ref) : null,
    });
    for (const child of findChildren(node, open)) visit(child, node, depth + 1);
  };
  visit(root, null, 0);

  return entries.length > 1 ? entries : null;
}

// A PR next to another in its stack, with the commit to open it at.
export interface AdjacentPR {
  uuid: string;
  title: string;
  // Null when the repo is unavailable or the PR has no commits, in which case
  // the PR opens on all of its commits.
  commit: string | null;
}

// The PRs before and after `uuid` in the stack's depth-first order, which is
// the order the PR list shows them in. The previous PR opens at its last
// commit and the next at its first, so stepping through commits continues
// from one PR into the next. `listsCommits` is false when the repo may be
// unavailable.
export function getAdjacentPRs(
  stack: StackEntry[],
  uuid: string,
  listsCommits = true,
): { previous: AdjacentPR | null; next: AdjacentPR | null } {
  const index = stack.findIndex((e) => e.uuid === uuid);
  const adjacent = (entry: StackEntry | undefined, end: 'first' | 'last'): AdjacentPR | null => {
    if (index < 0 || !entry) return null;
    const pr = listsCommits ? getPRByUuid(entry.uuid) : null;
    const commits = pr ? listCommits(pr.repo_path, pr.base_commit, pr.head_commit) : [];
    const commit = end === 'first' ? commits[0] : commits.at(-1);
    return { uuid: entry.uuid, title: entry.title, commit: commit?.sha ?? null };
  };
  return {
    previous: adjacent(stack[index - 1], 'last'),
    next: adjacent(stack[index + 1], 'first'),
  };
}
