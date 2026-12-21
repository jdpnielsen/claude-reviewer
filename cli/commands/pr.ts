import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { Option, type Command } from 'commander';

import { relocateComments } from '../../lib/comment-relocation';
import {
  createPR,
  deletePR,
  getComments,
  getLatestDiff,
  getPRByUuid,
  getReplies,
  listOpenPRs,
  listPRs,
  updatePRDiff,
  updatePRMetadata,
  updatePRStatus,
  type Comment,
  type PullRequest,
} from '../../lib/database';
import { CommentRelocationStatus, PullRequestStatus, PushStatus } from '../../lib/enum';
import {
  checkoutRef,
  currentRef,
  deleteBranch,
  forkPoint,
  getPushStatus,
  getRefDiff,
  hasUncommittedChanges,
  isAncestor,
  isRepoAvailable,
  rebaseOnto,
  resolveRefSha,
  worktreeForBranch,
} from '../../lib/git';
import { sameChanges } from '../../lib/patch-hash';
import { statusAfterUpdate } from '../../lib/pr-sync';
import { inSameProject, inSameRepository, recordProjectRoot } from '../../lib/projects';
import { describePushStatus, pushStatusLabel, type PushInfo } from '../../lib/push-status';
import { shortSha } from '../../lib/short-sha';
import { getStack, type StackEntry } from '../../lib/stack';
import { findChildren, findParent, groupStacks, isOpenStatus } from '../../lib/stack-grouping';
import { printComment } from '../comment-format';
import {
  DEFAULT_PORT,
  confirm,
  exit,
  fail,
  getCwd,
  getReviewUrl,
  parseIntOption,
  requirePR,
  resolveRepo,
} from '../context';
import { escape, panel, print, printRaw, table } from '../output';
import { serverDeps } from './server';

// GitHub-style status colors
export const STATUS_COLORS: Record<PullRequestStatus, string> = {
  [PullRequestStatus.Pending]: '#d29922', // GitHub yellow
  [PullRequestStatus.Approved]: '#3fb950', // GitHub green
  [PullRequestStatus.ChangesRequested]: '#f85149', // GitHub red
  [PullRequestStatus.Merged]: '#a371f7', // GitHub purple
  [PullRequestStatus.Closed]: '#8b949e', // GitHub gray
};

function statusMarkup(status: PullRequestStatus): string {
  const color = STATUS_COLORS[status] ?? 'white';
  return `[${color}]${status}[/${color}]`;
}

const PUSH_STATUS_STYLES: Record<PushStatus, string> = {
  [PushStatus.NotPushed]: 'dim',
  [PushStatus.RemoteDeleted]: 'red',
  [PushStatus.InSync]: 'green',
  [PushStatus.Ahead]: 'yellow',
  [PushStatus.Behind]: 'yellow',
  [PushStatus.Diverged]: 'yellow',
  [PushStatus.Unknown]: 'dim',
};

function pushMarkup(push: PushInfo, text = pushStatusLabel(push)): string {
  const style = PUSH_STATUS_STYLES[push.status];
  return `[${style}]${escape(text)}[/${style}]`;
}

// -----------------------------------------------------------------------------
// Git and repository helpers
// -----------------------------------------------------------------------------

/** A path with symlinks resolved, as Python's Path.resolve() returns it.
 * Falls back to the plain absolute path when it doesn't exist. */
function realPath(dir: string): string {
  try {
    return fs.realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
}

function isDirectory(dir: string): boolean {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/** The SHA `ref` resolves to, or null when it doesn't resolve. */
// The top-level directory of the checkout the command runs in, or null
// outside a git repository.
function cwdRepoRoot(): string | null {
  try {
    const gitRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: getCwd(),
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return gitRoot ? realPath(gitRoot) : null;
  } catch {
    return null;
  }
}

function resolveRef(repoPath: string, ref: string): string | null {
  try {
    return resolveRefSha(repoPath, ref);
  } catch {
    return null;
  }
}

/** The SHA `ref` resolves to; fails with an error when it doesn't resolve. */
function requireRef(repoPath: string, ref: string): string {
  const sha = resolveRef(repoPath, ref);
  if (sha === null) fail(`Ref '${escape(ref)}' not found in ${escape(repoPath)}`);
  return sha;
}

/** The checked-out branch, or null for a detached HEAD. */
function currentBranch(repoPath: string): string | null {
  try {
    return execFileSync('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], {
      cwd: repoPath,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

function localBranches(repoPath: string): string[] {
  return execFileSync('git', ['for-each-ref', '--format=%(refname:short)', 'refs/heads'], {
    cwd: repoPath,
    encoding: 'utf-8',
  })
    .split('\n')
    .filter(Boolean);
}

/** The `base...head` diff, without git's final newline (as GitPython returned it). */
function getDiff(repoPath: string, base: string, head: string): string {
  return getRefDiff(repoPath, base, head).replace(/\n$/, '');
}

/** The repo's default branch: origin's HEAD, else a conventionally named
 * local branch, else "main". */
function detectDefaultBase(repoPath: string): string {
  let remoteInfo = '';
  try {
    remoteInfo = execFileSync('git', ['remote', 'show', 'origin'], {
      cwd: repoPath,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    // No origin, or it can't be reached: the local branches are checked next.
  }
  for (const line of remoteInfo.split('\n')) {
    if (line.includes('HEAD branch:')) {
      const remoteDefault = line.split(':')[1].trim();
      if (remoteDefault) return remoteDefault;
    }
  }

  const branches = localBranches(repoPath);
  for (const name of ['main', 'master', 'trunk', 'development']) {
    if (branches.includes(name)) return name;
  }
  return 'main';
}

/**
 * The open PR whose branch `headRef` was cut from, so a new PR stacks on it
 * rather than on the default branch. Of several (a chain a <- b <- head), the
 * nearest one: the candidate every other candidate is an ancestor of. A PR
 * branch with nothing beyond the default branch is left out, since every
 * branch descends from that.
 */
function detectStackParent(
  repoPath: string,
  headRef: string,
  defaultBase: string,
): PullRequest | null {
  const candidates = listOpenPRs(repoPath).filter(
    (p) =>
      p.head_ref !== headRef &&
      p.head_ref !== defaultBase &&
      resolveRef(repoPath, p.head_ref) !== null &&
      isAncestor(repoPath, p.head_ref, headRef) &&
      !isAncestor(repoPath, p.head_ref, defaultBase),
  );
  return (
    candidates.find((c) => candidates.every((o) => isAncestor(repoPath, o.head_ref, c.head_ref))) ??
    null
  );
}

// -----------------------------------------------------------------------------
// Stack helpers
// -----------------------------------------------------------------------------

/** The open PR this one is stacked on, if any. */
function getParentPR(pr: PullRequest): PullRequest | null {
  return findParent(pr, listOpenPRs(pr.repo_path));
}

/** The open PRs stacked directly on this one. Unlike lib/stack.ts's
 * getChildren, this returns them for a closed PR too, as the Python CLI's
 * db.get_child_prs did. */
function getChildPRs(pr: PullRequest): PullRequest[] {
  return findChildren(pr, listOpenPRs(pr.repo_path));
}

/** Whether the parent's branch has moved (amended, rebased or extended) since
 * the child was cut from it, so the child needs restacking. */
function isStale(repoPath: string, parent: PullRequest, child: PullRequest): boolean {
  return !isAncestor(repoPath, parent.head_ref, child.head_ref);
}

/**
 * Re-diff a PR's current base_ref/head_ref into a new revision and move its
 * comments along with it. Returns the new revision and the comments that
 * this re-diff orphaned, as they were before it (comments orphaned earlier
 * are not included). Leaves the status alone.
 */
function rediffPR(pr: PullRequest, repoPath: string): { revision: number; orphaned: Comment[] } {
  const diff = getDiff(repoPath, pr.base_ref, pr.head_ref);
  const headCommit = resolveRefSha(repoPath, pr.head_ref);
  const baseCommit = resolveRefSha(repoPath, pr.base_ref);
  const before = getComments(pr.uuid);
  const result = updatePRDiff(pr.uuid, diff, headCommit, baseCommit);
  relocateComments(
    pr.uuid,
    repoPath,
    result.oldBaseCommit,
    result.oldHeadCommit,
    baseCommit,
    headCommit,
  );
  const orphanedNow = new Set(
    getComments(pr.uuid)
      .filter((c) => c.status === CommentRelocationStatus.Orphaned)
      .map((c) => c.uuid),
  );
  const orphaned = before.filter(
    (c) => c.status !== CommentRelocationStatus.Orphaned && orphanedNow.has(c.uuid),
  );
  return { revision: result.revision, orphaned };
}

/**
 * Re-diff a PR that moved without its own changes changing: restacked onto
 * its parent, or moved to the base branch after its parent closed. Keeps its
 * review status when its changes are the same (see sameChanges), otherwise
 * sets it to pending.
 * Returns whether the diff changed.
 */
function rediffKeepingReview(pr: PullRequest, repoPath: string): boolean {
  const previousDiff = getLatestDiff(pr.uuid) ?? '';
  rediffPR(pr, repoPath);
  if (sameChanges(previousDiff, getLatestDiff(pr.uuid) ?? '')) return false;
  updatePRStatus(pr.uuid, PullRequestStatus.Pending);
  return true;
}

/**
 * The commit to cut `child` at when rebasing it onto `parent`'s new tip: the
 * parent tip it was cut from, so only the child's own commits replay. That is
 * normally the child's recorded base_commit; when that is not in the child's
 * history (it was re-diffed after its parent moved), git's reflog-based fork
 * point.
 */
function restackUpstream(repoPath: string, parent: PullRequest, child: PullRequest): string | null {
  if (child.base_commit && isAncestor(repoPath, child.base_commit, child.head_ref)) {
    return child.base_commit;
  }
  return forkPoint(repoPath, parent.head_ref, child.head_ref);
}

function checkoutQuietly(repoPath: string, ref: string): void {
  try {
    checkoutRef(repoPath, ref);
  } catch {
    // GitOps.checkout returned a failure result rather than raising.
  }
}

/**
 * Rebase every stale PR stacked above `pr` onto its parent's current branch,
 * top-down, re-diffing each one. Stops at the first PR it can't rebase.
 * Leaves the last rebased branch checked out.
 *
 * Returns the restacked PRs, those of them whose diff changed (reset to
 * pending), and whether it stopped on a failure.
 */
function restackAbove(
  repoPath: string,
  pr: PullRequest,
): { restacked: PullRequest[]; reset: PullRequest[]; failed: boolean } {
  const restacked: PullRequest[] = [];
  const reset: PullRequest[] = [];
  // Top-down, so each child is rebased onto a parent that has already been
  // restacked, and read again from the database for its parent's new tip.
  const queue = [pr];
  while (queue.length > 0) {
    const parent = queue.shift()!;
    for (const child of getChildPRs(parent)) {
      if (!isStale(repoPath, parent, child)) {
        queue.push(child);
        continue;
      }

      const upstream = restackUpstream(repoPath, parent, child);
      if (upstream === null) {
        print(
          `[red]Couldn't tell where PR #${child.uuid} (${escape(child.head_ref)}) was cut from ` +
            `${escape(parent.head_ref)}[/red]`,
        );
        print(
          `[dim]Rebase it by hand (\`git rebase --onto ${escape(parent.head_ref)} ` +
            `<old ${escape(parent.head_ref)} tip> ${escape(child.head_ref)}\`), then run ` +
            `\`claude-reviewer update ${child.uuid}\`[/dim]`,
        );
        return { restacked, reset, failed: true };
      }

      const result = rebaseOnto(repoPath, parent.head_ref, upstream, child.head_ref);
      if (!result.success) {
        print(
          `[red]Rebasing PR #${child.uuid} (${escape(child.head_ref)}) onto ` +
            `${escape(parent.head_ref)} failed - it's been left as it was:[/red]\n` +
            escape(result.message),
        );
        print(
          `[dim]Resolve it by hand with \`git rebase --onto ${escape(parent.head_ref)} ` +
            `${upstream.slice(0, 12)} ${escape(child.head_ref)}\`, then run ` +
            `\`claude-reviewer restack ${parent.uuid}\` again[/dim]`,
        );
        return { restacked, reset, failed: true };
      }

      if (rediffKeepingReview(child, repoPath)) reset.push(child);
      restacked.push(child);
      print(
        `[green]Restacked PR #${child.uuid} (${escape(child.head_ref)}) onto ` +
          `${escape(parent.head_ref)}[/green]`,
      );
      queue.push(getPRByUuid(child.uuid)!);
    }
  }
  return { restacked, reset, failed: false };
}

/**
 * For a PR merged elsewhere: rebase each PR stacked directly on it onto its
 * base branch, leaving out its commits, retarget it there, and restack the
 * PRs above it. Returns false, leaving the rest untouched, at the first
 * rebase that fails.
 */
function rebaseChildrenOntoBase(
  pr: PullRequest,
  children: PullRequest[],
  repoPath: string,
): boolean {
  if (hasUncommittedChanges(repoPath)) {
    print('[red]Error: Repository has uncommitted changes[/red]');
    print(
      '[dim]Commit or stash them first - the PRs stacked on this one are rebased ' +
        `onto ${escape(pr.base_ref)}[/dim]`,
    );
    return false;
  }

  const originalRef = currentRef(repoPath);
  try {
    for (const child of children) {
      const upstream = restackUpstream(repoPath, pr, child);
      if (upstream === null) {
        print(
          `[red]Couldn't tell where PR #${child.uuid} (${escape(child.head_ref)}) was cut from ` +
            `${escape(pr.head_ref)}[/red]`,
        );
        print(
          `[dim]Rebase it by hand (\`git rebase --onto ${escape(pr.base_ref)} ` +
            `<old ${escape(pr.head_ref)} tip> ${escape(child.head_ref)}\`), then run ` +
            `\`claude-reviewer update ${child.uuid} --base ${escape(pr.base_ref)}\`[/dim]`,
        );
        return false;
      }

      const result = rebaseOnto(repoPath, pr.base_ref, upstream, child.head_ref);
      if (!result.success) {
        print(
          `[red]Rebasing PR #${child.uuid} (${escape(child.head_ref)}) onto ` +
            `${escape(pr.base_ref)} failed - it's been left as it was:[/red]\n` +
            escape(result.message),
        );
        print(
          `[dim]Resolve it by hand with \`git rebase --onto ${escape(pr.base_ref)} ` +
            `${upstream.slice(0, 12)} ${escape(child.head_ref)}\`, then run ` +
            `\`claude-reviewer update ${child.uuid} --base ${escape(pr.base_ref)}\`[/dim]`,
        );
        return false;
      }

      updatePRMetadata(child.uuid, { base_ref: pr.base_ref });
      const reset = rediffKeepingReview({ ...child, base_ref: pr.base_ref }, repoPath);
      const note = reset ? ' (diff changed - status reset to pending)' : '';
      print(
        `[green]Rebased PR #${child.uuid} (${escape(child.head_ref)}) onto ` +
          `${escape(pr.base_ref)}${note}[/green]`,
      );

      const above = restackAbove(repoPath, getPRByUuid(child.uuid)!);
      for (const c of above.reset) {
        print(
          `[yellow]PR #${c.uuid}'s diff changed while restacking - ` +
            'status reset to pending[/yellow]',
        );
      }
      if (above.failed) return false;
    }
    return true;
  } finally {
    checkoutQuietly(repoPath, originalRef);
  }
}

/**
 * Delete a closed PR's local branch. Keeps it, printing what to do instead,
 * when it has commits past the PR's recorded head (unless `force`) or is
 * checked out in a worktree. Returns whether the branch is gone.
 */
function deletePRBranch(pr: PullRequest, repoPath: string, force: boolean): boolean {
  const branch = escape(pr.head_ref);
  if (!isDirectory(repoPath)) {
    print(
      `[yellow]Kept branch ${branch}: the checkout at ${escape(repoPath)} no longer exists[/yellow]`,
    );
    return false;
  }

  const tip = resolveRef(repoPath, `refs/heads/${pr.head_ref}`);
  if (tip === null) {
    print(`[dim]Branch ${branch} is already deleted[/dim]`);
    return true;
  }

  if (!force && pr.head_commit && tip !== pr.head_commit) {
    print(
      `[yellow]Kept branch ${branch}: its tip ${shortSha(tip)} isn't the PR's head ` +
        `${shortSha(pr.head_commit)}, so it has commits the review never included. ` +
        'Pass --force to delete it anyway.[/yellow]',
    );
    return false;
  }

  const worktree = worktreeForBranch(repoPath, pr.head_ref);
  if (worktree) {
    const how = worktree.isMain
      ? 'check out another branch there'
      : `remove that worktree (\`git worktree remove ${escape(worktree.path)}\`)`;
    print(
      `[yellow]Kept branch ${branch}: it's checked out at ${escape(worktree.path)}. ` +
        `To delete it, ${how}, then run \`git branch -D ${branch}\`.[/yellow]`,
    );
    return false;
  }

  const result = deleteBranch(repoPath, pr.head_ref);
  if (!result.success) {
    print(`[red]Couldn't delete branch ${branch}: ${escape(result.message)}[/red]`);
    return false;
  }
  print(`[dim]Deleted branch ${branch} (was ${shortSha(tip)})[/dim]`);
  return true;
}

/** Print a stack as an indented tree on its root's base branch, marking the
 * current PR and any PR whose parent has moved on without it, with each PR's
 * push status. */
function printStack(current: PullRequest, stack: StackEntry[]): void {
  print(`\n[bold]Stack[/bold] [dim](on ${escape(stack[0].base_ref)})[/dim]`);
  for (const entry of stack) {
    const marker = entry.uuid === current.uuid ? '[bold cyan]→[/bold cyan]' : ' ';
    const stale = entry.stale ? ' [yellow]needs restack[/yellow]' : '';
    const push = entry.push ? ` ${pushMarkup(entry.push)}` : '';
    print(
      `${marker} ${'  '.repeat(entry.depth)}#${entry.uuid} ${escape(entry.title)} ` +
        `[dim](${escape(entry.head_ref)})[/dim] ${statusMarkup(entry.status)}${stale}${push}`,
    );
  }
}

/** After a PR's branch moved, print any stack edge touching it that now needs
 * restacking: its children, which were cut from its old tip, and the PR
 * itself if its own parent moved on without it. */
function warnStaleStack(repoPath: string, pr: PullRequest): void {
  const parent = getParentPR(pr);
  if (parent && isStale(repoPath, parent, pr)) {
    print(
      `\n[yellow]This PR is stacked on PR #${parent.uuid} (${escape(parent.head_ref)}), which ` +
        `has moved since it was cut. Run \`claude-reviewer restack ${parent.uuid}\`.[/yellow]`,
    );
  }

  const stale = getChildPRs(pr).filter((c) => isStale(repoPath, pr, c));
  if (stale.length > 0) {
    print(
      `\n[yellow]${stale.length} PR(s) stacked on this one still sit on its old commits:[/yellow]`,
    );
    for (const c of stale) {
      print(`  PR #${c.uuid} (${escape(c.head_ref)}) ${escape(c.title)}`);
    }
    print(`[dim]Run \`claude-reviewer restack ${pr.uuid}\` to rebase them.[/dim]`);
  }
}

/** Reorder a PR listing so each stacked PR is directly under its parent,
 * paired with its depth. */
export function orderByStack(prs: PullRequest[]): [PullRequest, number][] {
  return groupStacks(prs).map(({ pr, depth }) => [pr, depth]);
}

// -----------------------------------------------------------------------------
// Commands
// -----------------------------------------------------------------------------

interface CreateOptions {
  title: string;
  description: string;
  base?: string;
  head?: string;
  repo: string;
  port: number;
}

async function create(options: CreateOptions): Promise<void> {
  const repoPath = realPath(resolveRepo(options.repo));
  if (!isRepoAvailable(repoPath)) fail(`Not a git repository: ${escape(repoPath)}`);

  const headRef = options.head || currentBranch(repoPath);
  if (!headRef) fail('HEAD is detached; pass --head to name the PR branch');

  // Auto-detect the base branch if not given: the branch of an open PR this
  // one was cut from (stacking on it), else the default branch.
  let base = options.base;
  if (!base) {
    base = detectDefaultBase(repoPath);
    const parent = detectStackParent(repoPath, headRef, base);
    if (parent) {
      base = parent.head_ref;
      print(
        `[dim]Stacking on PR #${parent.uuid} (${escape(base)}) - ` +
          'pass --base to target another branch[/dim]',
      );
    } else {
      print(`[dim]Auto-detected base branch: ${escape(base)}[/dim]`);
    }
  }

  if (headRef === base) {
    fail(`Head branch '${escape(headRef)}' is the same as base branch '${escape(base)}'`);
  }

  const baseCommit = requireRef(repoPath, base);
  const headCommit = requireRef(repoPath, headRef);

  const diff = getDiff(repoPath, base, headRef);
  if (!diff.trim()) {
    print(`[yellow]Warning: No changes between ${escape(base)} and ${escape(headRef)}[/yellow]`);
  }

  const prUuid = createPR(
    repoPath,
    options.title,
    base,
    headRef,
    baseCommit,
    headCommit,
    diff,
    options.description,
  );
  recordProjectRoot(repoPath);

  const reviewUrl = getReviewUrl(prUuid, options.port);
  const webUIStatus = (await serverDeps.isWebUiRunning(options.port))
    ? ''
    : '\n\n[yellow]⚠ Web UI is not running.[/yellow]\n' +
      '[dim]Start it with: claude-reviewer serve[/dim]';

  panel(
    `[green]PR #${prUuid} created successfully[/green]\n\n` +
      `Title: ${escape(options.title)}\n` +
      `Branch: ${escape(headRef)} -> ${escape(base)}\n` +
      `\n[bold]Review URL:[/bold] ${reviewUrl}` +
      webUIStatus,
    'New PR Created',
  );
}

interface ListOptions {
  repo?: string;
  status?: PullRequestStatus;
  limit: number;
  all?: boolean;
}

function list(options: ListOptions): void {
  let repoPath: string | undefined;
  if (options.repo) {
    repoPath = realPath(resolveRepo(options.repo));
  } else if (!options.all) {
    // Scope to the git repo the command runs in, if any. Outside one (or
    // without git), every repo's PRs are listed.
    repoPath = cwdRepoRoot() ?? undefined;
  }

  const prs = listPRs({ repoPath, status: options.status, limit: options.limit });

  if (prs.length === 0) {
    if (repoPath) {
      print(`[dim]No PRs found for repository: ${escape(repoPath)}[/dim]`);
      print('[dim]Use --all to see PRs from other repositories[/dim]');
    } else {
      print('[dim]No PRs found[/dim]');
    }
    return;
  }

  const title =
    options.all || !repoPath
      ? 'Pull Requests'
      : `Pull Requests (${escape(path.basename(repoPath))})`;
  const rows = orderByStack(prs).map(([pr, depth]) => {
    const stackPrefix = depth ? '  '.repeat(depth - 1) + '└─ ' : '';
    const shortTitle = pr.title.slice(0, 40) + (pr.title.length > 40 ? '...' : '');
    // Closing a PR can delete its branch, so only an open PR's is compared.
    const remote = isOpenStatus(pr.status)
      ? pushMarkup(getPushStatus(pr.repo_path, pr.head_ref))
      : '[dim]-[/dim]';
    return [
      `[cyan]${pr.uuid}[/cyan]`,
      escape(stackPrefix + shortTitle),
      `[dim]${escape(pr.head_ref)}[/dim]`,
      `[bold]${statusMarkup(pr.status)}[/bold]`,
      remote,
      `[dim]${pr.updated_at ? String(pr.updated_at).slice(0, 16) : '-'}[/dim]`,
    ];
  });
  table(
    title,
    [
      { header: 'ID' },
      { header: 'Title' },
      { header: 'Branch' },
      { header: 'Status' },
      { header: 'Remote' },
      { header: 'Updated' },
    ],
    rows,
  );
}

interface CloseOptions {
  merged?: boolean;
  deleteBranch?: boolean;
  force?: boolean;
  yes?: boolean;
  repo?: string;
}

async function close(prId: string, options: CloseOptions): Promise<void> {
  const pr = requirePR(prId);
  const repoPath = options.repo ? resolveRepo(options.repo) : pr.repo_path;
  const force = Boolean(options.force);

  if (pr.status === PullRequestStatus.Merged || pr.status === PullRequestStatus.Closed) {
    print(`[yellow]PR '${escape(prId)}' is already ${pr.status}[/yellow]`);
    if (options.deleteBranch) {
      if (!options.yes && !(await confirm(`Delete its branch ${escape(pr.head_ref)}?`, '--yes')))
        return;
      if (!deletePRBranch(pr, repoPath, force)) exit(1);
    }
    return;
  }

  let action = options.merged ? 'close as merged' : 'close';
  if (options.deleteBranch) action += ` and delete branch ${escape(pr.head_ref)} of`;
  if (
    !options.yes &&
    !(await confirm(
      `Are you sure you want to ${action} PR #${prId} '${escape(pr.title)}'?`,
      '--yes',
    ))
  ) {
    return;
  }

  const children = getChildPRs(pr);
  if (children.length > 0) {
    if (!isDirectory(repoPath)) {
      // Nothing to rebase or re-diff without the checkout; only point the
      // stacked PRs at the branch this one was headed for.
      for (const child of children) {
        updatePRMetadata(child.uuid, { base_ref: pr.base_ref });
        print(
          `[dim]Retargeted PR #${child.uuid} (${escape(child.head_ref)}) at ` +
            `${escape(pr.base_ref)}[/dim]`,
        );
      }
    } else if (options.merged) {
      if (!rebaseChildrenOntoBase(pr, children, repoPath)) {
        print(
          `[yellow]PR #${prId} was left open. Run \`claude-reviewer close ${prId} ` +
            '--merged` again once the rebase is resolved.[/yellow]',
        );
        exit(1);
      }
    } else {
      for (const child of children) {
        updatePRMetadata(child.uuid, { base_ref: pr.base_ref });
        const reset = rediffKeepingReview({ ...child, base_ref: pr.base_ref }, repoPath);
        const note = reset ? ' (diff changed - status reset to pending)' : '';
        print(
          `[dim]Retargeted PR #${child.uuid} (${escape(child.head_ref)}) at ` +
            `${escape(pr.base_ref)}${note}[/dim]`,
        );
      }
    }
  }

  updatePRStatus(prId, options.merged ? PullRequestStatus.Merged : PullRequestStatus.Closed);
  print(`[green]PR #${prId} ${options.merged ? 'closed as merged' : 'closed'}[/green]`);
  if (options.deleteBranch) deletePRBranch(pr, repoPath, force);
}

async function deleteCommand(prId: string, options: { force?: boolean }): Promise<void> {
  const pr = requirePR(prId);

  if (!options.force) {
    print(
      `[bold red]Warning: This will permanently delete PR #${prId} and all its ` +
        'comments/reviews.[/bold red]',
    );
    if (
      !(await confirm(
        `Are you sure you want to delete PR #${prId} '${escape(pr.title)}'?`,
        '--force',
      ))
    ) {
      print('[dim]Aborted[/dim]');
      return;
    }
  }

  if (deletePR(prId)) {
    print(`[green]PR #${prId} deleted[/green]`);
  } else {
    print(`[red]Failed to delete PR #${prId}[/red]`);
  }
}

interface UpdateOptions {
  repo?: string;
  title?: string;
  description?: string;
  base?: string;
  head?: string;
}

// The checkout `update` without --repo moves a PR to: the one the command
// runs in, when it is another clone of the PR's project (or the PR's own
// checkout is gone) and has both of the PR's branches. A checkout that is
// another worktree of the PR's repository shares its branches, so the PR
// stays where it is. Prints why it moves the PR, or why it doesn't when the
// branches are missing.
function cloneToMoveTo(pr: PullRequest, baseRef: string, headRef: string): string | null {
  const cwdRoot = cwdRepoRoot();
  if (cwdRoot === null || cwdRoot === pr.repo_path) return null;
  if (inSameRepository(cwdRoot, pr.repo_path) || !inSameProject(cwdRoot, pr.repo_path)) {
    return null;
  }
  const missing = [baseRef, headRef].filter((ref) => resolveRef(cwdRoot, ref) === null);
  if (missing.length > 0) {
    print(
      `[yellow]Not moving the PR to ${escape(cwdRoot)}: it has no branch ` +
        `${missing.map(escape).join(' or ')}. Diffing ${escape(pr.repo_path)} instead.[/yellow]`,
    );
    return null;
  }
  print(`[dim]Moving the PR to ${escape(cwdRoot)}, the clone this command runs in[/dim]`);
  return cwdRoot;
}

function update(prId: string, options: UpdateOptions): void {
  const pr = requirePR(prId);
  const { title, description, base, head } = options;

  const repoPath = options.repo
    ? realPath(resolveRepo(options.repo))
    : (cloneToMoveTo(pr, base || pr.base_ref, head || pr.head_ref) ?? pr.repo_path);
  // Only a real move is saved: a --repo naming the checkout the PR already
  // uses changes nothing.
  const newRepoPath = repoPath !== pr.repo_path ? repoPath : undefined;
  if (!isRepoAvailable(repoPath)) {
    print(`[red]Error: Not a git repository: ${escape(repoPath)}[/red]`);
    if (!options.repo) {
      print(
        "[dim]If the PR's checkout moved or its worktree was removed, point it at " +
          'another checkout with --repo[/dim]',
      );
    }
    exit(1);
  }

  const baseRef = base || pr.base_ref;
  const headRef = head || pr.head_ref;

  // Everything is validated before anything changes, so a bad ref leaves the
  // PR and its comments as they were. A new checkout needs both refs checked,
  // even unchanged ones.
  if ((base || head) && baseRef === headRef) {
    fail(`Base branch '${escape(baseRef)}' is the same as head branch '${escape(headRef)}'`);
  }
  if ((base || newRepoPath) && resolveRef(repoPath, baseRef) === null) {
    fail(`Base branch '${escape(baseRef)}' not found in ${escape(repoPath)}`);
  }
  if ((head || newRepoPath) && resolveRef(repoPath, headRef) === null) {
    fail(`Head branch '${escape(headRef)}' not found in ${escape(repoPath)}`);
  }

  // Diffing comes first (it can still fail), so nothing is written until it
  // has succeeded.
  const previousDiff = getLatestDiff(prId) ?? '';
  const { revision, orphaned } = rediffPR(
    { ...pr, base_ref: baseRef, head_ref: headRef },
    repoPath,
  );
  updatePRMetadata(prId, {
    title,
    description,
    base_ref: base || undefined,
    head_ref: head || undefined,
    repo_path: newRepoPath,
  });

  // Back to pending for re-review, unless an approval still covers the same
  // changes.
  const status = statusAfterUpdate(pr.status, previousDiff, getLatestDiff(prId) ?? '');
  updatePRStatus(prId, status);

  let changes = '';
  if (title) changes += `Title: ${escape(title)}\n`;
  if (description !== undefined) {
    changes += description ? 'Description: updated\n' : 'Description: cleared\n';
  }
  if (base) changes += `Base: ${escape(pr.base_ref)} -> ${escape(baseRef)}\n`;
  if (head) changes += `Head: ${escape(pr.head_ref)} -> ${escape(headRef)}\n`;
  if (newRepoPath) changes += `Repository: ${escape(pr.repo_path)} -> ${escape(newRepoPath)}\n`;
  if (changes) changes += '\n';

  panel(
    `[green]PR #${prId} updated to revision ${revision}[/green]\n\n` +
      changes +
      (status === PullRequestStatus.Approved
        ? `Status kept at ${statusMarkup(status)}: the changes are the same`
        : 'Status reset to [yellow]pending[/yellow] for re-review'),
    'PR Updated',
  );

  // A resolved thread is finished, so only open ones need moving.
  const openOrphans = orphaned.filter((c) => !c.resolved);
  if (openOrphans.length > 0) {
    print(
      `\n[yellow]${openOrphans.length} open comment thread(s) couldn't be re-anchored` +
        ' - the code they were on changed too much to follow:[/yellow]',
    );
    for (const c of openOrphans) printComment(c, getReplies(c.uuid));
    print(
      `\n[dim]Where the code moved, run \`claude-reviewer move ${prId} <comment-uuid>` +
        ' -l FILE:LINE`, or `--commit-message REF` for a comment on a commit message.' +
        " Where it's gone, reply explaining why.[/dim]",
    );
  }

  warnStaleStack(repoPath, getPRByUuid(prId)!);
}

function restack(prId: string, options: { repo?: string }): void {
  const pr = requirePR(prId);
  const repoPath = options.repo ? resolveRepo(options.repo) : pr.repo_path;
  if (!isRepoAvailable(repoPath)) fail(`Not a git repository: ${escape(repoPath)}`);

  if (hasUncommittedChanges(repoPath)) {
    print('[red]Error: Repository has uncommitted changes[/red]');
    print('[dim]Please commit or stash changes before restacking[/dim]');
    exit(1);
  }

  const originalRef = currentRef(repoPath);
  const { restacked, reset, failed } = restackAbove(repoPath, pr);

  checkoutQuietly(repoPath, originalRef);

  if (restacked.length === 0 && !failed) {
    print('[dim]Nothing to restack - every PR above this one is up to date[/dim]');
  }
  for (const c of reset) {
    print(
      `[yellow]PR #${c.uuid}'s diff changed while restacking - status reset to pending[/yellow]`,
    );
  }
  if (failed) exit(1);
}

function show(prId: string): void {
  const pr = requirePR(prId);
  const push = isOpenStatus(pr.status) ? getPushStatus(pr.repo_path, pr.head_ref) : null;

  let info =
    `[bold]Title:[/bold] ${escape(pr.title)}\n` +
    `[bold]Status:[/bold] ${statusMarkup(pr.status)}\n` +
    `[bold]Repository:[/bold] ${escape(pr.repo_path)}\n` +
    `[bold]Branch:[/bold] ${escape(pr.head_ref)} -> ${escape(pr.base_ref)}\n` +
    (push ? `[bold]Remote:[/bold] ${pushMarkup(push, describePushStatus(push))}\n` : '') +
    `[bold]Created:[/bold] ${pr.created_at}\n` +
    `[bold]Updated:[/bold] ${pr.updated_at}`;
  if (pr.description) info += `\n\n[bold]Description:[/bold]\n${escape(pr.description)}`;

  panel(info, `PR #${pr.uuid}`);

  // Staleness needs git; without the repo the stack is printed without it.
  const stack = getStack(pr, { checkStale: isRepoAvailable(pr.repo_path) });
  if (stack) printStack(pr, stack);

  const comments = getComments(prId);
  const unresolvedCount = comments.filter((c) => !c.resolved).length;
  if (comments.length > 0) {
    print(`\n[bold]Comments:[/bold] ${comments.length} (${unresolvedCount} unresolved)`);
  }

  const diff = getLatestDiff(prId);
  if (diff) {
    print('\n[bold]Diff preview:[/bold]');
    const lines = diff.split('\n');
    let preview = lines.slice(0, 20).join('\n');
    if (lines.length > 20) preview += '\n... (truncated)';
    printRaw(preview);
  }
}

export function register(program: Command): void {
  program
    .command('create')
    .description('Create a new PR for review.')
    // -h is --head here, as it was with click.
    .helpOption('--help', 'display help for command')
    .requiredOption('-t, --title <title>', 'PR title')
    .option('-d, --description <description>', 'PR description', '')
    .option('-b, --base <base>', 'Base branch (default: auto-detect main/master)')
    .option('-h, --head <head>', 'Head branch (default: current branch)')
    .option('-r, --repo <repo>', 'Path to git repository', '.')
    .option('-p, --port <port>', 'Port for review URL', parseIntOption, DEFAULT_PORT)
    .action((options: CreateOptions) => create(options));

  program
    .command('status')
    .description('Check the status of a PR.')
    .argument('<pr_id>')
    .action((prId: string) => {
      const pr = requirePR(prId);
      print(statusMarkup(pr.status));
    });

  program
    .command('list')
    .description(
      'List PRs.\n\nBy default, shows PRs for the current repository only.\n' +
        'Use --all to show PRs from all repositories.',
    )
    .option('-r, --repo <repo>', 'Filter by repository path')
    .addOption(new Option('-s, --status <status>').choices(Object.values(PullRequestStatus)))
    .option('-l, --limit <limit>', 'Maximum number of PRs to show', parseIntOption, 20)
    .option('-a, --all', 'Show PRs from all repositories')
    .action((options: ListOptions) => list(options));

  program
    .command('close')
    .description(
      'Close a PR. Pass --merged once its branch has landed elsewhere.\n\n' +
        'claude-reviewer never merges anything: push an approved branch and merge\n' +
        'it on GitHub (or wherever), then close the PR here with --merged.\n\n' +
        'PRs stacked directly on this one are retargeted at its base branch. With\n' +
        "--merged they are also rebased onto that branch, leaving out this PR's\n" +
        'commits, and the PRs stacked above them are restacked. If a rebase fails,\n' +
        "the PR stays open so the close can be run again once it's resolved.\n\n" +
        "--delete-branch then deletes the PR's local branch (`git branch -D`), but\n" +
        "keeps it when it has commits the PR doesn't (unless --force) or is checked\n" +
        "out somewhere. On a PR that's already closed it only deletes the branch.",
    )
    .argument('<pr_id>')
    .option('--merged', 'Record the PR as merged elsewhere (e.g. on GitHub) instead of abandoned')
    .option('--delete-branch', "Delete the PR's local branch after closing it")
    .option('--force', "With --delete-branch: delete it even if it has commits the PR doesn't")
    .option('-y, --yes', 'Close without asking for confirmation')
    .option('-r, --repo <repo>', 'Path to git repository')
    .action((prId: string, options: CloseOptions) => close(prId, options));

  program
    .command('delete')
    .description('Delete a PR and all associated data.')
    .argument('<pr_id>')
    .option('-f, --force', 'Force delete without confirmation')
    .action((prId: string, options: { force?: boolean }) => deleteCommand(prId, options));

  program
    .command('update')
    .description('Update PR diff after making changes, optionally retitling or retargeting it.')
    // -h is --head here, as it was with click.
    .helpOption('--help', 'display help for command')
    .argument('<pr_id>')
    .option(
      '-r, --repo <repo>',
      'Move the PR to another checkout of its repo, e.g. after its worktree was removed ' +
        '(keeps the current one by default)',
    )
    .option('-t, --title <title>', 'New PR title (keeps the current one by default)')
    .option(
      '-d, --description <description>',
      "New PR description (keeps the current one by default; pass '' to clear it)",
    )
    .option('-b, --base <base>', 'Retarget the PR at a new base branch and re-diff against it')
    .option('-h, --head <head>', 'Repoint the PR at a new head branch and re-diff from it')
    .action((prId: string, options: UpdateOptions) => update(prId, options));

  program
    .command('restack')
    .description(
      "Rebase every PR stacked above PR_ID onto its parent's current branch.\n\n" +
        'Run it after amending or rebasing a PR that others are stacked on. PR_ID\n' +
        "itself doesn't move - to restack a whole stack, pass its bottom PR.",
    )
    .argument('<pr_id>')
    .option('-r, --repo <repo>', 'Path to git repository')
    .action((prId: string, options: { repo?: string }) => restack(prId, options));

  program
    .command('show')
    .description('Show detailed information about a PR.')
    .argument('<pr_id>')
    .action((prId: string) => show(prId));
}
