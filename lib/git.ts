import { execFile, execFileSync } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { simpleGit, SimpleGit } from 'simple-git';

import { planAutosquash, squashMessages, type AutosquashKind } from './autosquash';
import { PushStatus } from './enum';
import { parseGitHubRemote } from './github-refs';
import { BoundedCache, isFullSha } from './memo';
import type { PushInfo } from './push-status';
import { shortSha } from './short-sha';

const FIELD_SEP = '\x1f';

export interface CommitInfo {
  sha: string;
  shortSha: string;
  message: string;
  body: string;
  author: string;
  date: string;
}

interface GitResult {
  success: boolean;
  message: string;
}

/**
 * Whether a PR's recorded repo path is still somewhere git can run.
 *
 * A PR outlives its checkout: one created inside a throwaway worktree (or in
 * a clone that was since moved or deleted) keeps a repo_path pointing at a
 * directory that no longer exists. Spawning git with a missing `cwd` fails as
 * a bare `spawnSync git ENOENT` - which reads as "git isn't installed" but
 * actually means "that directory is gone" - so callers check this first and
 * degrade to the stored diff instead of putting the PR permanently out of
 * reach behind a 500.
 *
 * Checks for `.git` as well as the directory itself: a leftover empty
 * worktree directory is just as unusable as a missing one, and `.git` is a
 * file (not a directory) inside a worktree, so a plain existence check covers
 * both layouts.
 */
export function isRepoAvailable(repoPath: string): boolean {
  try {
    return fs.statSync(repoPath).isDirectory() && fs.existsSync(path.join(repoPath, '.git'));
  } catch {
    // statSync throws (ENOENT/EACCES) rather than returning - either way git
    // can't run there.
    return false;
  }
}

const execFileAsync = promisify(execFile);

const MAX_BUFFER = 10 * 1024 * 1024;

// execFile's stdout, with `input` written to the command's stdin.
function execFileWithInput(
  file: string,
  args: string[],
  cwd: string,
  input: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      file,
      args,
      { cwd, encoding: 'utf-8', maxBuffer: MAX_BUFFER },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
    child.stdin?.end(input);
  });
}

// Commit counts by repo path and range. A range between two commit SHAs
// always has the same commits, so a count is stored for the server's
// lifetime.
const commitCounts = new Map<string, number>();

/**
 * Count the commits in `baseCommit..headCommit` - the same range listCommits
 * walks, without reading every commit's message just to take a length. Runs
 * git without blocking the event loop, and only once per repo path and pair
 * of SHAs. Rejects when git fails, such as when a commit no longer exists;
 * a failure is not stored.
 */
export async function countCommits(
  repoPath: string,
  baseCommit: string,
  headCommit: string,
): Promise<number> {
  const key = `${repoPath}\0${baseCommit}..${headCommit}`;
  const stored = commitCounts.get(key);
  if (stored !== undefined) return stored;
  const { stdout } = await execFileAsync(
    'git',
    ['rev-list', '--count', `${baseCommit}..${headCommit}`],
    { cwd: repoPath, encoding: 'utf-8' },
  );
  const count = parseInt(stdout.trim(), 10);
  commitCounts.set(key, count);
  return count;
}

function listCommitsArgs(baseCommit: string, headCommit: string): string[] {
  return [
    'log',
    // NUL-terminates each commit's record instead of the default blank
    // line, so records split unambiguously even though %b (body) may
    // itself contain blank lines/newlines - a plain '\n' split (safe when
    // the format was subject-only) would otherwise fragment a single
    // commit's body across multiple "records". A literal NUL can't be
    // embedded in an argv string (Node/execve both reject it), so this
    // relies on git's own -z flag to emit it in the output instead.
    '-z',
    '--reverse',
    `--format=%H${FIELD_SEP}%s${FIELD_SEP}%b${FIELD_SEP}%an${FIELD_SEP}%aI`,
    `${baseCommit}..${headCommit}`,
  ];
}

function parseCommits(output: string): CommitInfo[] {
  return output
    .split('\0')
    .filter((record) => record.length > 0)
    .map((record) => {
      const [sha, message, body, author, date] = record.split(FIELD_SEP);
      return { sha, shortSha: shortSha(sha), message, body, author, date };
    });
}

// listCommits' results by repo path and range, for ranges between two full
// SHAs, which always have the same commits.
const commitLists = new BoundedCache<CommitInfo[]>(500);

function commitListKey(repoPath: string, baseCommit: string, headCommit: string): string | null {
  return isFullSha(baseCommit) && isFullSha(headCommit)
    ? `${repoPath}\0${baseCommit}..${headCommit}`
    : null;
}

/**
 * List the commits in `baseCommit..headCommit`, oldest-first (`--reverse`)
 * so callers can render/step through them in the order they were authored.
 */
export function listCommits(
  repoPath: string,
  baseCommit: string,
  headCommit: string,
): CommitInfo[] {
  const key = commitListKey(repoPath, baseCommit, headCommit);
  const cached = key && commitLists.get(key);
  if (cached) return [...cached];
  const commits = parseCommits(
    execFileSync('git', listCommitsArgs(baseCommit, headCommit), {
      cwd: repoPath,
      encoding: 'utf-8',
      maxBuffer: MAX_BUFFER,
    }),
  );
  if (key) commitLists.set(key, commits);
  return [...commits];
}

/** listCommits, running git without blocking the event loop. */
export async function listCommitsAsync(
  repoPath: string,
  baseCommit: string,
  headCommit: string,
): Promise<CommitInfo[]> {
  const key = commitListKey(repoPath, baseCommit, headCommit);
  const cached = key && commitLists.get(key);
  if (cached) return [...cached];
  const { stdout } = await execFileAsync('git', listCommitsArgs(baseCommit, headCommit), {
    cwd: repoPath,
    encoding: 'utf-8',
    maxBuffer: MAX_BUFFER,
  });
  const commits = parseCommits(stdout);
  if (key) commitLists.set(key, commits);
  return [...commits];
}

/**
 * The paths among `paths` that the repo's `.gitattributes` files at `ref`
 * mark `linguist-generated`, the attribute GitHub uses to collapse
 * generated files such as `dist/**` in its diffs. The attributes are read
 * from `ref`'s tree, so they match the commit being reviewed rather than the
 * working tree. Returns an empty list when `git check-attr` fails, such as
 * with a git older than 2.40, which has no `--source`.
 */
export function generatedPaths(repoPath: string, ref: string, paths: string[]): string[] {
  if (paths.length === 0) return [];
  const key = generatedPathsKey(repoPath, ref, paths);
  const cached = key && generatedPathLists.get(key);
  if (cached) return [...cached];
  let output: string;
  try {
    output = execFileSync('git', generatedArgs(ref), {
      cwd: repoPath,
      input: paths.join('\0') + '\0',
      encoding: 'utf-8',
      maxBuffer: MAX_BUFFER,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch {
    return [];
  }
  const generated = parseGenerated(output);
  if (key) generatedPathLists.set(key, generated);
  return [...generated];
}

/** generatedPaths, running git without blocking the event loop. */
export async function generatedPathsAsync(
  repoPath: string,
  ref: string,
  paths: string[],
): Promise<string[]> {
  if (paths.length === 0) return [];
  const key = generatedPathsKey(repoPath, ref, paths);
  const cached = key && generatedPathLists.get(key);
  if (cached) return [...cached];
  let output: string;
  try {
    output = await execFileWithInput('git', generatedArgs(ref), repoPath, paths.join('\0') + '\0');
  } catch {
    return [];
  }
  const generated = parseGenerated(output);
  if (key) generatedPathLists.set(key, generated);
  return [...generated];
}

const generatedArgs = (ref: string): string[] => [
  'check-attr',
  '-z',
  '--stdin',
  `--source=${ref}`,
  'linguist-generated',
];

// generatedPaths' results by repo path, commit and paths, for a full SHA,
// whose .gitattributes files don't change.
const generatedPathLists = new BoundedCache<string[]>(200);

function generatedPathsKey(repoPath: string, ref: string, paths: string[]): string | null {
  return isFullSha(ref) ? `${repoPath}\0${ref}\0${paths.join('\0')}` : null;
}

function parseGenerated(output: string): string[] {
  // With -z, each path is printed as `<path>\0<attribute>\0<value>\0`.
  const fields = output.split('\0');
  const generated: string[] = [];
  for (let i = 0; i + 2 < fields.length; i += 3) {
    const value = fields[i + 2];
    if (value === 'set' || value === 'true') generated.push(fields[i]);
  }
  return generated;
}

/** Options for getCommitDiff and getRefDiff. */
export type DiffOptions = {
  /**
   * Leave out lines that differ only in whitespace (`git diff -w`). A file
   * whose changes are all whitespace is left out of the diff altogether.
   */
  ignoreWhitespace?: boolean;
};

function diffArgs(range: string, options: DiffOptions): string[] {
  return ['diff', '--no-color', ...(options.ignoreWhitespace ? ['-w'] : []), range];
}

export function getCommitDiff(repoPath: string, sha: string, options: DiffOptions = {}): string {
  const cwd = repoPath;
  // "sha^..sha" diffs against the first parent even for a merge commit,
  // so this doesn't need special-casing for merge commits in the PR range.
  return execFileSync('git', diffArgs(`${sha}^..${sha}`, options), {
    cwd,
    encoding: 'utf-8',
    maxBuffer: MAX_BUFFER,
  });
}

/** getCommitDiff, running git without blocking the event loop. */
export async function getCommitDiffAsync(
  repoPath: string,
  sha: string,
  options: DiffOptions = {},
): Promise<string> {
  const { stdout } = await execFileAsync('git', diffArgs(`${sha}^..${sha}`, options), {
    cwd: repoPath,
    encoding: 'utf-8',
    maxBuffer: MAX_BUFFER,
  });
  return stdout;
}

/**
 * Diff a PR's whole range, `baseRef...headRef` (three-dot: changes on the head
 * branch since it diverged from base). This mirrors the CLI's `update` command
 * (git_ops.py get_diff) exactly so a web-triggered sync produces the same diff
 * snapshot the CLI would.
 */
export function getRefDiff(
  repoPath: string,
  baseRef: string,
  headRef: string,
  options: DiffOptions = {},
): string {
  const cwd = repoPath;
  return execFileSync('git', diffArgs(`${baseRef}...${headRef}`, options), {
    cwd,
    encoding: 'utf-8',
    maxBuffer: MAX_BUFFER,
  });
}

/** getRefDiff, running git without blocking the event loop. */
export async function getRefDiffAsync(
  repoPath: string,
  baseRef: string,
  headRef: string,
  options: DiffOptions = {},
): Promise<string> {
  const { stdout } = await execFileAsync('git', diffArgs(`${baseRef}...${headRef}`, options), {
    cwd: repoPath,
    encoding: 'utf-8',
    maxBuffer: MAX_BUFFER,
  });
  return stdout;
}

/** Resolve a ref (branch/tag/sha) to its full commit SHA. */
export function resolveRefSha(repoPath: string, ref: string): string {
  const cwd = repoPath;
  return execFileSync('git', ['rev-parse', `${ref}^{commit}`], { cwd, encoding: 'utf-8' }).trim();
}

// Whether `ancestor` is reachable from `descendant` (`git merge-base
// --is-ancestor`). False for an unknown ref as well as a non-ancestor.
export function isAncestor(repoPath: string, ancestor: string, descendant: string): boolean {
  const cwd = repoPath;
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', ancestor, descendant], {
      cwd,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

// Whether the checkout has uncommitted changes (untracked files included, as
// `git status` lists them).
export function hasUncommittedChanges(repoPath: string): boolean {
  const cwd = repoPath;
  return execFileSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf-8' }).trim() !== '';
}

// The branch checked out, or the commit for a detached HEAD - what to check
// out again after rebasing other branches.
export function currentRef(repoPath: string): string {
  const cwd = repoPath;
  const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
    cwd,
    encoding: 'utf-8',
  }).trim();
  return branch === 'HEAD' ? resolveRefSha(repoPath, 'HEAD') : branch;
}

export function checkoutRef(repoPath: string, ref: string): void {
  execFileSync('git', ['checkout', '-q', ref], {
    cwd: repoPath,
    stdio: 'ignore',
  });
}

// Where `branch` forked from `upstream`, consulting upstream's reflog so it
// still finds the old tip after upstream was amended or rebased. Null when
// the reflog no longer has it. Mirrors the CLI's GitOps.fork_point.
export function forkPoint(repoPath: string, upstream: string, branch: string): string | null {
  try {
    const sha = execFileSync('git', ['merge-base', '--fork-point', upstream, branch], {
      cwd: repoPath,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return sha || null;
  } catch {
    return null;
  }
}

// Replay the commits on `branch` after `upstream` onto `newBase` (`git rebase
// --onto`), leaving `branch` checked out. Aborts on a conflict, so a failure
// leaves the branch where it was. Mirrors the CLI's GitOps.rebase_onto.
export function rebaseOnto(
  repoPath: string,
  newBase: string,
  upstream: string,
  branch: string,
): GitResult {
  const cwd = repoPath;
  try {
    execFileSync('git', ['rebase', '--onto', newBase, upstream, branch], {
      cwd,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { success: true, message: `Rebased ${branch} onto ${newBase}` };
  } catch (error: unknown) {
    try {
      execFileSync('git', ['rebase', '--abort'], { cwd, stdio: 'ignore' });
    } catch {
      // Nothing to abort - the rebase never started.
    }
    const stderr = (error as { stderr?: string }).stderr;
    return {
      success: false,
      message: stderr?.trim() || (error instanceof Error ? error.message : 'Unknown error'),
    };
  }
}

// Delete a local branch with `git branch -D`, merged or not - a branch
// squash-merged elsewhere never counts as merged here. Mirrors the CLI's
// GitOps.delete_branch.
export function deleteBranch(repoPath: string, branch: string): GitResult {
  try {
    execFileSync('git', ['branch', '-D', branch], {
      cwd: repoPath,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { success: true, message: `Deleted branch ${branch}` };
  } catch (error: unknown) {
    const stderr = (error as { stderr?: string }).stderr;
    return {
      success: false,
      message: stderr?.trim() || (error instanceof Error ? error.message : 'Unknown error'),
    };
  }
}

// The worktree `branch` is checked out in, and whether it's the main
// worktree; null when no worktree has it checked out. Mirrors the CLI's
// GitOps.worktree_for_branch.
export function worktreeForBranch(
  repoPath: string,
  branch: string,
): { path: string; isMain: boolean } | null {
  const output = execFileSync('git', ['worktree', 'list', '--porcelain'], {
    cwd: repoPath,
    encoding: 'utf-8',
  });
  const entries = output.trim().split('\n\n');
  for (const [index, entry] of entries.entries()) {
    const lines = entry.split('\n');
    if (lines.includes(`branch refs/heads/${branch}`)) {
      return { path: lines[0].replace(/^worktree /, ''), isMain: index === 0 };
    }
  }
  return null;
}

// getBlobHash's results for full SHAs.
const blobHashes = new BoundedCache<string>(2000);

/**
 * The git blob hash of a file's content as of a specific commit/ref, or null
 * if the file doesn't exist there (deleted, not yet added, or renamed away).
 * Content-addressed, so this is a fingerprint of what's actually in the file
 * - it survives a rebase/amend that rewrites the commit SHA without touching
 * this file's content, but changes the moment the content itself does. Used
 * to detect whether a "mark reviewed" flag is still valid (see the
 * reviewed-files API route) without needing to re-read/diff the file.
 */
export function getBlobHash(repoPath: string, sha: string, filePath: string): string | null {
  const key = isFullSha(sha) ? `${repoPath}\0${sha}\0${filePath}` : null;
  const cached = key && blobHashes.get(key);
  if (cached) return cached;
  try {
    const hash = execFileSync('git', ['rev-parse', '--verify', `${sha}:${filePath}`], {
      cwd: repoPath,
      encoding: 'utf-8',
    }).trim();
    if (key) blobHashes.set(key, hash);
    return hash;
  } catch {
    // Not cached, since a fetch can bring the commit in.
    return null;
  }
}

/**
 * A commit's full message (subject plus body, `%B`), or null if the commit
 * doesn't resolve in this repo. Trailing whitespace is stripped because git
 * appends its own newline to the formatted output, which would otherwise make
 * the hash below depend on git's formatting rather than on the message.
 */
export function getCommitMessage(repoPath: string, sha: string): string | null {
  const key = `${repoPath}\0${sha}`;
  const cached = commitMessages.get(key);
  if (cached !== undefined) return cached;
  let message: string;
  try {
    message = execFileSync('git', ['log', '-1', '--format=%B', sha], {
      cwd: repoPath,
      encoding: 'utf-8',
      maxBuffer: MAX_BUFFER,
    }).trimEnd();
  } catch {
    return null;
  }
  if (isFullSha(sha)) commitMessages.set(key, message);
  return message;
}

/** getCommitMessage, running git without blocking the event loop. */
export async function getCommitMessageAsync(repoPath: string, sha: string): Promise<string | null> {
  const key = `${repoPath}\0${sha}`;
  const cached = commitMessages.get(key);
  if (cached !== undefined) return cached;
  let message: string;
  try {
    const { stdout } = await execFileAsync('git', ['log', '-1', '--format=%B', sha], {
      cwd: repoPath,
      encoding: 'utf-8',
      maxBuffer: MAX_BUFFER,
    });
    message = stdout.trimEnd();
  } catch {
    return null;
  }
  if (isFullSha(sha)) commitMessages.set(key, message);
  return message;
}

// Commit messages by repo path and full SHA. A commit's message is part of
// what its SHA hashes, so it never changes.
const commitMessages = new BoundedCache<string>(2000);

/**
 * A fingerprint of a commit's message text, playing exactly the role
 * getBlobHash plays for a file: it's what a "message reviewed" mark stores,
 * so the mark survives a rebase that only re-SHAs the commit and goes stale
 * the moment the wording actually changes. Not the commit SHA itself, which
 * also moves when the tree, parent or author date change - none of which the
 * reviewer was looking at when they approved the message.
 */
export function getCommitMessageHash(repoPath: string, sha: string): string | null {
  const message = getCommitMessage(repoPath, sha);
  return message === null ? null : messageHash(message);
}

/** getCommitMessageHash, running git without blocking the event loop. */
export async function getCommitMessageHashAsync(
  repoPath: string,
  sha: string,
): Promise<string | null> {
  const message = await getCommitMessageAsync(repoPath, sha);
  return message === null ? null : messageHash(message);
}

function messageHash(message: string): string {
  return createHash('sha1').update(message, 'utf-8').digest('hex');
}

/** Read a file's content as of a specific commit (`git show sha:path`). */
export function getFileAtCommit(repoPath: string, sha: string, filePath: string): string | null {
  const cwd = repoPath;
  try {
    return execFileSync('git', ['show', `${sha}:${filePath}`], {
      cwd,
      encoding: 'utf-8',
      maxBuffer: 10 * 1024 * 1024,
    });
  } catch {
    // The file doesn't exist at this commit (added later, deleted, renamed,
    // or the commit itself no longer exists) - null means "nothing to anchor
    // against here."
    return null;
  }
}

interface PatchIdEntry {
  sha: string;
  patchId: string;
}

/**
 * `git log -p <revs> | git patch-id --stable`, piped through Node instead of
 * a shell (execFileSync's `input` option feeds the first command's stdout as
 * the second command's stdin) so no shell interpretation of `revs` is
 * needed. Each output line is `<patch-id> <commit-sha>` - patch-id hashes a
 * commit's diff content only, so it survives being replayed onto a different
 * base (a pure rebase), unlike the commit's own SHA.
 *
 * `revs` is `git log` arguments naming the commits, in the order wanted -
 * see rangeRevs and listRevs.
 */
function computePatchIdEntries(cwd: string, revs: string[]): PatchIdEntry[] {
  let log: string;
  try {
    log = execFileSync('git', ['log', '-p', '--no-color', ...revs], {
      cwd,
      encoding: 'utf-8',
      maxBuffer: 50 * 1024 * 1024,
    });
  } catch {
    return [];
  }
  if (!log.trim()) return [];

  const output = execFileSync('git', ['patch-id', '--stable'], {
    cwd,
    encoding: 'utf-8',
    input: log,
    maxBuffer: 50 * 1024 * 1024,
  });

  return output
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line): PatchIdEntry | null => {
      const [patchId, sha] = line.split(' ');
      return patchId && sha ? { sha, patchId } : null;
    })
    .filter((entry): entry is PatchIdEntry => entry !== null);
}

interface MessageEntry {
  sha: string;
  message: string;
}

function computeMessageEntries(cwd: string, revs: string[]): MessageEntry[] {
  let output: string;
  try {
    output = execFileSync(
      'git',
      ['log', '-z', `--format=%H${FIELD_SEP}%s${FIELD_SEP}%b`, ...revs],
      { cwd, encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 },
    );
  } catch {
    return [];
  }
  return output
    .split('\0')
    .filter((record) => record.length > 0)
    .map((record) => {
      const [sha, subject, body] = record.split(FIELD_SEP);
      return { sha, message: `${subject}\n${body}` };
    });
}

// `git log` arguments for a range's commits, oldest-first...
const rangeRevs = (base: string, head: string) => ['--reverse', `${base}..${head}`];
// ...and for exactly the commits given, in the order given. Never call with an
// empty list: `git log --no-walk` with no commits named walks HEAD instead.
const listRevs = (shas: string[]) => ['--no-walk=unsorted', ...shas];

export interface CommitCorrespondence {
  /** oldSha -> newSha, for every old commit a matching new commit was found for. */
  matched: Map<string, string>;
  /** oldSha, for every old commit nothing could be matched to (dropped, squashed
   * away, or a split this couldn't safely attribute to one side). */
  unmatched: string[];
  /** The new commits, oldest first. From a range, commits that change no
   * file (empty, or merges) are left out. */
  newShas: string[];
}

/**
 * Match commits from an old `oldBase..oldHead` range to their counterparts in
 * a new `newBase..newHead` range after a rebase/amend/force-push, so callers
 * can relocate anything keyed to the old SHAs (comments, `commit_relocations`
 * rows). Three-tier, in order, greedy and deterministic (oldest-first, per each
 * range's own commit order) - no positional/index-based fallback, so a commit
 * split into several (or dropped outright) is left unmatched rather than
 * guessed at:
 *
 * 1. Patch-id: survives a pure rebase/reorder (diff content unchanged).
 * 2. Commit message: catches an amend that changed the diff but kept the
 *    message.
 * 3. Commit subject: catches a commit whose diff and message body both
 *    changed, when no other remaining commit on either side has its subject.
 *
 * `oldShas` (from `listCommits`, not from the patch-id/message passes) is the
 * ground truth for which old commits need an answer - if patch-id/log
 * computation fails outright for the old range (e.g. its objects were
 * garbage-collected before this ran), every old commit still comes back
 * unmatched rather than silently vanishing from both `matched` and
 * `unmatched`.
 */
export function computeCommitCorrespondence(
  repoPath: string,
  oldBase: string,
  oldHead: string,
  newBase: string,
  newHead: string,
): CommitCorrespondence {
  const cwd = repoPath;

  let oldShas: string[];
  try {
    oldShas = listCommits(repoPath, oldBase, oldHead).map((c) => c.sha);
  } catch {
    oldShas = [];
  }
  if (oldShas.length === 0) return { matched: new Map(), unmatched: [], newShas: [] };

  return matchCommits(cwd, oldShas, rangeRevs(oldBase, oldHead), rangeRevs(newBase, newHead));
}

/**
 * computeCommitCorrespondence's matching, for commits named one by one
 * rather than as ranges: the autosquash preview's commits, which no range
 * reaches. Old commits whose objects are gone (git gc has pruned an
 * unreferenced preview commit) come back unmatched.
 */
export function computeCommitListCorrespondence(
  repoPath: string,
  oldShas: string[],
  newShas: string[],
): CommitCorrespondence {
  const cwd = repoPath;
  const present = existingCommits(cwd, oldShas);
  const presentShas = oldShas.filter((sha) => present.has(sha));
  const missingShas = oldShas.filter((sha) => !present.has(sha));
  if (presentShas.length === 0 || newShas.length === 0) {
    return { matched: new Map(), unmatched: [...oldShas], newShas };
  }

  const { matched, unmatched } = matchCommits(
    cwd,
    presentShas,
    listRevs(presentShas),
    listRevs(newShas),
  );
  return { matched, unmatched: [...unmatched, ...missingShas], newShas };
}

// Which of `shas` name a commit this repo still has.
function existingCommits(cwd: string, shas: string[]): Set<string> {
  if (shas.length === 0) return new Set();
  const output = execFileSync('git', ['cat-file', '--batch-check=%(objectname) %(objecttype)'], {
    cwd,
    encoding: 'utf-8',
    input: `${shas.join('\n')}\n`,
  });
  // A missing object's line is `<name> missing`, whatever the format.
  return new Set(
    output
      .split('\n')
      .map((line) => line.split(' '))
      .filter(([, type]) => type === 'commit')
      .map(([sha]) => sha),
  );
}

function matchCommits(
  cwd: string,
  oldShas: string[],
  oldRevs: string[],
  newRevs: string[],
): CommitCorrespondence {
  const oldPatchIdBySha = new Map(
    computePatchIdEntries(cwd, oldRevs).map((e) => [e.sha, e.patchId]),
  );
  const newByPatchId = new Map<string, string[]>();
  const newShas: string[] = [];
  for (const { sha, patchId } of computePatchIdEntries(cwd, newRevs)) {
    newShas.push(sha);
    const list = newByPatchId.get(patchId);
    if (list) list.push(sha);
    else newByPatchId.set(patchId, [sha]);
  }

  const matched = new Map<string, string>();
  const claimedNewShas = new Set<string>();
  const afterPatchId: string[] = [];

  for (const sha of oldShas) {
    const patchId = oldPatchIdBySha.get(sha);
    const candidates = patchId ? newByPatchId.get(patchId) : undefined;
    const next = candidates?.shift();
    if (next) {
      matched.set(sha, next);
      claimedNewShas.add(next);
    } else {
      afterPatchId.push(sha);
    }
  }

  if (afterPatchId.length === 0) return { matched, unmatched: [], newShas };

  // Message fallback for anything patch-id couldn't match - join on identical
  // subject+body among commits not already claimed on the new side.
  const oldMessageBySha = new Map(
    computeMessageEntries(cwd, oldRevs).map((e) => [e.sha, e.message]),
  );
  const newByMessage = new Map<string, string[]>();
  const newMessageBySha = new Map<string, string>();
  for (const { sha, message } of computeMessageEntries(cwd, newRevs)) {
    if (claimedNewShas.has(sha)) continue;
    newMessageBySha.set(sha, message);
    const list = newByMessage.get(message);
    if (list) list.push(sha);
    else newByMessage.set(message, [sha]);
  }

  const afterMessage: string[] = [];
  for (const sha of afterPatchId) {
    const message = oldMessageBySha.get(sha);
    const candidates = message ? newByMessage.get(message) : undefined;
    const next = candidates?.shift();
    if (next) {
      matched.set(sha, next);
      claimedNewShas.add(next);
    } else {
      afterMessage.push(sha);
    }
  }

  if (afterMessage.length === 0) return { matched, unmatched: [], newShas };

  // Subject fallback for a commit whose diff and message body both changed
  // (a fixup folded in and the body reworded in the same rebase). A subject
  // is less specific than a whole message, so it only matches when exactly
  // one remaining old commit and exactly one unclaimed new commit have it.
  const subjectOf = (message: string) => message.slice(0, message.indexOf('\n'));
  const oldBySubject = groupBy(
    afterMessage.filter((sha) => oldMessageBySha.has(sha)),
    (sha) => subjectOf(oldMessageBySha.get(sha)!),
  );
  const newBySubject = groupBy([...newByMessage.values()].flat(), (sha) =>
    subjectOf(newMessageBySha.get(sha)!),
  );

  const unmatched: string[] = [];
  for (const sha of afterMessage) {
    const message = oldMessageBySha.get(sha);
    const subject = message === undefined ? undefined : subjectOf(message);
    const olds = subject === undefined ? undefined : oldBySubject.get(subject);
    const news = subject === undefined ? undefined : newBySubject.get(subject);
    if (olds?.length === 1 && news?.length === 1) {
      matched.set(sha, news[0]);
    } else {
      unmatched.push(sha);
    }
  }

  return { matched, unmatched, newShas };
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = groups.get(k);
    if (list) list.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

export interface AbsorbedCommit {
  sha: string;
  shortSha: string;
  message: string;
  kind: AutosquashKind;
}

/** One commit of the branch as `rebase -i --autosquash` would leave it. */
export interface SquashedCommit extends CommitInfo {
  /** The PR commit this one was built from - the fixups' target. */
  originalSha: string;
  /** The fixup!/amend!/squash! commits folded into it, in the order applied. */
  absorbed: AbsorbedCommit[];
  /** False when the commit came through untouched and `sha` is still the
   * PR's own commit; true once folding, or rebasing onto a folded commit,
   * gave it a new one that exists only for this preview. */
  rewritten: boolean;
  /** See SquashedMessage.needsEdit. */
  messageNeedsEdit: boolean;
  /** The commits - the target and/or its amend!/squash! steps - whose own
   * message text ended up in this one's (see SquashedMessage.sources). */
  messageSources: string[];
  /** See AutosquashGroup.unmatchedMarker. */
  unmatchedMarker: boolean;
}

export interface AutosquashConflict {
  /** The commit that didn't apply cleanly... */
  sha: string;
  shortSha: string;
  message: string;
  /** ...and the commit it was being folded into (itself, for a plain commit
   * being rebased after an earlier fold). */
  targetSha: string;
  files: string[];
}

export interface AutosquashResult {
  /** Stops short of the commit that conflicted, when one did. */
  commits: SquashedCommit[];
  conflict: AutosquashConflict | null;
  /** Whether the last squashed commit has the same tree as the PR's head -
   * i.e. squashing changed only how the history is split up, not the end
   * result. Always false when replay stopped on a conflict. */
  matchesHead: boolean;
  /** The PR commit shas this was computed from, so a client can tell once
   * the branch has moved on without it. */
  sourceShas: string[];
}

class CherryPickConflict extends Error {
  constructor(readonly files: string[]) {
    super('cherry-pick conflict');
  }
}

/**
 * The tree `commit` leaves when cherry-picked onto `onto`, via
 * `git merge-tree --write-tree` (git 2.40+ for --merge-base): a real
 * three-way merge that never touches the index or working tree, so the
 * preview can't disturb a checkout someone is working in. It only writes the
 * resulting tree/blob objects into the object store, unreferenced.
 */
function cherryPickTree(cwd: string, onto: string, commit: string): string {
  try {
    const output = execFileSync(
      'git',
      [
        'merge-tree',
        '--write-tree',
        '--name-only',
        '--no-messages',
        `--merge-base=${commit}^`,
        onto,
        commit,
      ],
      { cwd, encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 },
    );
    return output.split('\n')[0].trim();
  } catch (error: unknown) {
    // Exit status 1 is merge-tree's "merged, with conflicts": the tree oid
    // on the first line, then one conflicted path per line up to a blank one.
    const failed = error as { status?: number; stdout?: string };
    if (failed.status === 1 && typeof failed.stdout === 'string') {
      const lines = failed.stdout.split('\n');
      const end = lines.indexOf('', 1);
      const files = lines.slice(1, end < 0 ? undefined : end).filter(Boolean);
      throw new CherryPickConflict([...new Set(files)]);
    }
    throw error;
  }
}

interface CommitIdentity {
  authorName: string;
  authorEmail: string;
  authorDate: string;
  committerName: string;
  committerEmail: string;
  committerDate: string;
}

function getCommitIdentity(cwd: string, sha: string): CommitIdentity {
  const output = execFileSync(
    'git',
    [
      'show',
      '-s',
      '--date=raw',
      `--format=%an${FIELD_SEP}%ae${FIELD_SEP}%ad${FIELD_SEP}%cn${FIELD_SEP}%ce${FIELD_SEP}%cd`,
      sha,
    ],
    { cwd, encoding: 'utf-8' },
  );
  const [authorName, authorEmail, authorDate, committerName, committerEmail, committerDate] = output
    .trimEnd()
    .split(FIELD_SEP);
  return { authorName, authorEmail, authorDate, committerName, committerEmail, committerDate };
}

/**
 * `git commit-tree` with every identity field pinned to `identity`, so the
 * same inputs always produce the same sha: a preview commit's URL survives a
 * server restart, and building one needs no user.name/user.email configured.
 * --no-gpg-sign because commit-tree honours commit.gpgSign, and a signing
 * prompt (or a missing key) has no business in a read-only preview.
 */
function commitTree(
  cwd: string,
  tree: string,
  parent: string,
  message: string,
  identity: CommitIdentity,
): string {
  return execFileSync('git', ['commit-tree', '--no-gpg-sign', '-p', parent, '-F', '-', tree], {
    cwd,
    encoding: 'utf-8',
    input: `${message}\n`,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: identity.authorName,
      GIT_AUTHOR_EMAIL: identity.authorEmail,
      GIT_AUTHOR_DATE: identity.authorDate,
      GIT_COMMITTER_NAME: identity.committerName,
      GIT_COMMITTER_EMAIL: identity.committerEmail,
      GIT_COMMITTER_DATE: identity.committerDate,
    },
  }).trim();
}

function tryResolveCommit(cwd: string, name: string): string | null {
  try {
    return execFileSync('git', ['rev-parse', '--verify', '--quiet', `${name}^{commit}`], {
      cwd,
      encoding: 'utf-8',
    }).trim();
  } catch {
    return null;
  }
}

/**
 * The PR's commits as `git rebase -i --autosquash --keep-base` would leave
 * them, without running a rebase: planAutosquash decides the grouping, then
 * each group is replayed with cherryPickTree/commitTree on top of the
 * previous one, starting from the branch's merge base (`--keep-base`, so the
 * preview shows the effect of squashing alone, not of catching up with the
 * base branch too).
 *
 * Commits are reused as-is until the first one that actually changes, just
 * as a real rebase fast-forwards over them - so those keep their real shas,
 * and everything keyed to them (comments, reviewed marks) still applies.
 * Everything from there on is a new, unreferenced commit that exists only in
 * the object store until git gc prunes it; being deterministic, it's simply
 * rebuilt with the same sha on the next request if that has happened.
 *
 * Throws for a range containing merge commits (autosquash would linearize
 * them, which is its own change to review) and for a git too old for
 * merge-tree --merge-base.
 */
export function autosquashCommits(
  repoPath: string,
  baseCommit: string,
  headCommit: string,
): AutosquashResult {
  const cwd = repoPath;
  const git = (args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf-8' }).trim();

  const merges = git(['rev-list', '--min-parents=2', '--count', `${baseCommit}..${headCommit}`]);
  if (parseInt(merges, 10) > 0) {
    throw new Error("Can't preview autosquash for a branch containing merge commits");
  }

  const commits = listCommits(repoPath, baseCommit, headCommit);
  const groups = planAutosquash(commits, (name) => tryResolveCommit(cwd, name));
  const sourceShas = commits.map((c) => c.sha);

  let tip = git(['merge-base', baseCommit, headCommit]);
  const squashed: SquashedCommit[] = [];

  // The parent of each commit that absorbs nothing, read in one git process:
  // such a commit is reused as is when its parent is the fold so far.
  const kept = groups.filter((g) => g.steps.length === 0).map((g) => g.target.sha);
  const keptParents = kept.length > 0 ? git(['rev-parse', ...kept.map((sha) => `${sha}^`)]) : '';
  const parents = new Map(keptParents.split('\n').map((parent, i) => [kept[i], parent]));

  for (const { target, steps, unmatchedMarker } of groups) {
    const absorbed = steps.map(({ commit, kind }) => ({
      sha: commit.sha,
      shortSha: commit.shortSha,
      message: commit.message,
      kind,
    }));

    if (steps.length === 0 && parents.get(target.sha) === tip) {
      squashed.push({
        ...target,
        originalSha: target.sha,
        absorbed,
        rewritten: false,
        messageNeedsEdit: false,
        messageSources: [target.sha],
        unmatchedMarker,
      });
      tip = target.sha;
      continue;
    }

    const identity = getCommitIdentity(cwd, target.sha);
    const targetMessage = getCommitMessage(repoPath, target.sha) ?? target.message;
    let applying: CommitInfo = target;
    try {
      // Each step is cherry-picked onto the fold so far, which has to be a
      // commit for merge-tree - these intermediates are never shown.
      let working = commitTree(
        cwd,
        cherryPickTree(cwd, tip, target.sha),
        tip,
        targetMessage,
        identity,
      );
      for (const step of steps) {
        applying = step.commit;
        working = commitTree(
          cwd,
          cherryPickTree(cwd, working, step.commit.sha),
          tip,
          targetMessage,
          identity,
        );
      }

      const { message, needsEdit, sources } = squashMessages(
        targetMessage,
        steps.map(({ commit, kind }) => ({
          kind,
          message: getCommitMessage(repoPath, commit.sha) ?? commit.message,
        })),
      );
      const sha = commitTree(cwd, git(['rev-parse', `${working}^{tree}`]), tip, message, identity);
      const [subject, ...bodyParagraphs] = message.split('\n\n');
      squashed.push({
        sha,
        shortSha: shortSha(sha),
        // %s folds a multi-line first paragraph onto one line; match it.
        message: subject.split('\n').join(' '),
        body: bodyParagraphs.join('\n\n'),
        author: target.author,
        date: target.date,
        originalSha: target.sha,
        absorbed,
        rewritten: true,
        messageNeedsEdit: needsEdit,
        messageSources: [target, ...steps.map((s) => s.commit)]
          .filter((_, i) => sources[i])
          .map((c) => c.sha),
        unmatchedMarker,
      });
      tip = sha;
    } catch (error: unknown) {
      if (!(error instanceof CherryPickConflict)) throw error;
      return {
        commits: squashed,
        conflict: {
          sha: applying.sha,
          shortSha: applying.shortSha,
          message: applying.message,
          targetSha: target.sha,
          files: error.files,
        },
        matchesHead: false,
        sourceShas,
      };
    }
  }

  const [tipTree, headTree] = git(['rev-parse', `${tip}^{tree}`, `${headCommit}^{tree}`]).split(
    '\n',
  );
  const matchesHead = tipTree === headTree;
  return { commits: squashed, conflict: null, matchesHead, sourceShas };
}

/** autosquashCommits' result, or why there isn't one. */
export type AutosquashPreview = ({ error: null } & AutosquashResult) | { error: string };

const PREVIEW_CACHE_SIZE = 32;
const previewCache = new Map<string, { error: null } & AutosquashResult>();

/**
 * autosquashCommits for a PR's current base and head, remembered per
 * (repo, base, head): the PR route asks on every 5s poll once anything is
 * keyed to a preview commit, and a replay is a few git processes per commit.
 * Safe to cache because the replay is deterministic - the same inputs give
 * the same commits - with one catch: git gc can prune the unreferenced
 * preview commits, so a cached result whose last commit is gone is rebuilt
 * (with the same shas) rather than served. Failures aren't cached.
 */
export function getAutosquashPreview(
  repoPath: string,
  baseCommit: string,
  headCommit: string,
): AutosquashPreview {
  const cwd = repoPath;
  const key = [cwd, baseCommit, headCommit].join('\0');

  const cached = previewCache.get(key);
  const tip = cached?.commits.at(-1)?.sha;
  if (cached && (!tip || existingCommits(cwd, [tip]).has(tip))) {
    // Re-insert, so the Map's insertion order doubles as least-recently-used.
    previewCache.delete(key);
    previewCache.set(key, cached);
    return cached;
  }

  let preview: { error: null } & AutosquashResult;
  try {
    preview = { error: null, ...autosquashCommits(repoPath, baseCommit, headCommit) };
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : 'Unknown error' };
  }
  previewCache.delete(key);
  previewCache.set(key, preview);
  if (previewCache.size > PREVIEW_CACHE_SIZE) {
    previewCache.delete(previewCache.keys().next().value as string);
  }
  return preview;
}

/**
 * Whether `sha` is a commit a PR's comments and reviewed marks may be keyed
 * to: one of its own, or one its autosquash preview built. The preview is
 * only built when the sha isn't one of the PR's own.
 */
export function isPRCommit(
  repoPath: string,
  baseCommit: string,
  headCommit: string,
  sha: string,
): boolean {
  if (listCommits(repoPath, baseCommit, headCommit).some((c) => c.sha === sha)) return true;
  const preview = getAutosquashPreview(repoPath, baseCommit, headCommit);
  return preview.error === null && preview.commits.some((c) => c.sha === sha);
}

// The GitHub repo ("owner/name") of the repo's origin remote, or null when it
// has no origin or origin is not on GitHub. Cached per repo path: the PR page
// polls the route that calls it every few seconds, and a remote rarely
// changes while the server runs.
const githubRepos = new Map<string, string | null>();
export function getGitHubRepo(repoPath: string): string | null {
  if (!githubRepos.has(repoPath)) {
    let repo: string | null = null;
    try {
      const url = execFileSync('git', ['remote', 'get-url', 'origin'], {
        cwd: repoPath,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      repo = parseGitHubRemote(url);
    } catch {
      // No origin remote.
    }
    githubRepos.set(repoPath, repo);
  }
  return githubRepos.get(repoPath) ?? null;
}

const REMOTES_PREFIX = 'refs/remotes/';

function pushInfo(status: PushStatus, remoteRef: string | null, ahead = 0, behind = 0): PushInfo {
  const remoteBranch = remoteRef?.startsWith(REMOTES_PREFIX)
    ? remoteRef.slice(REMOTES_PREFIX.length)
    : remoteRef;
  return { status, remoteBranch, ahead, behind };
}

function readGit(cwd: string, args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

async function readGitAsync(cwd: string, args: string[]): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf-8' });
    return stdout.trim();
  } catch {
    return null;
  }
}

// Git reads as a generator: it yields each git command's arguments and is
// resumed with the command's trimmed output, or null when the command fails.
// runGitSteps and runGitStepsAsync run the same steps with readGit and
// readGitAsync.
type GitSteps<T> = Generator<string[], T, string | null>;

function runGitSteps<T>(cwd: string, steps: GitSteps<T>): T {
  let step = steps.next(null);
  while (!step.done) step = steps.next(readGit(cwd, step.value));
  return step.value;
}

async function runGitStepsAsync<T>(cwd: string, steps: GitSteps<T>): Promise<T> {
  let step = steps.next(null);
  while (!step.done) step = steps.next(await readGitAsync(cwd, step.value));
  return step.value;
}

// The remote `git push` would use for a branch with no push destination
// configured: remote.pushDefault, else the only remote, else "origin".
function* defaultPushRemote(): GitSteps<string | null> {
  const remotes = ((yield ['remote']) ?? '').split('\n').filter(Boolean);
  const pushDefault = yield ['config', '--get', 'remote.pushDefault'];
  if (pushDefault && remotes.includes(pushDefault)) return pushDefault;
  if (remotes.length === 1) return remotes[0];
  return remotes.includes('origin') ? 'origin' : null;
}

function* pushStatusSteps(branch: string): GitSteps<PushInfo> {
  const localRef = `refs/heads/${branch}`;

  // for-each-ref matches its pattern as a prefix or glob, so keep only the
  // line for the branch itself.
  const line = (
    (yield ['for-each-ref', '--format=%(refname)%00%(push)%00%(upstream)', localRef]) ?? ''
  )
    .split('\n')
    .map((l) => l.split('\0'))
    .find(([refname]) => refname === localRef);
  if (!line) return pushInfo(PushStatus.Unknown, null);
  const [, push, upstream] = line;

  let remoteRef: string;
  if (push.startsWith(REMOTES_PREFIX)) {
    remoteRef = push;
  } else if (upstream.startsWith(REMOTES_PREFIX)) {
    remoteRef = upstream;
  } else {
    const remote = yield* defaultPushRemote();
    if (!remote) return pushInfo(PushStatus.Unknown, null);
    remoteRef = `${REMOTES_PREFIX}${remote}/${branch}`;
  }

  const exists = (ref: string) => ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`];
  if ((yield exists(remoteRef)) === null) {
    // An upstream is set by a push or by tracking a remote branch, so one
    // that no longer exists was deleted on the remote and then pruned.
    if (upstream.startsWith(REMOTES_PREFIX) && (yield exists(upstream)) === null) {
      return pushInfo(PushStatus.RemoteDeleted, upstream);
    }
    return pushInfo(PushStatus.NotPushed, null);
  }

  const counts = yield ['rev-list', '--left-right', '--count', `${localRef}...${remoteRef}`];
  if (counts === null) return pushInfo(PushStatus.Unknown, remoteRef);
  const [ahead, behind] = counts.split(/\s+/).map(Number);
  const status =
    ahead && behind
      ? PushStatus.Diverged
      : ahead
        ? PushStatus.Ahead
        : behind
          ? PushStatus.Behind
          : PushStatus.InSync;
  return pushInfo(status, remoteRef, ahead, behind);
}

/**
 * How local branch `branch` compares with the remote-tracking branch it is
 * pushed to. Reads only refs on disk, without network access, so the result
 * is as recent as the last fetch or push.
 *
 * The remote-tracking branch is the branch's push destination (`%(push)`,
 * which follows push.default and the pushRemote settings), else its upstream,
 * else `<remote>/<branch>` on the remote from defaultPushRemote. Returns
 * Unknown rather than throwing when git fails.
 */
export function getPushStatus(repoPath: string, branch: string): PushInfo {
  if (!isRepoAvailable(repoPath)) return pushInfo(PushStatus.Unknown, null);
  return runGitSteps(repoPath, pushStatusSteps(branch));
}

/** getPushStatus, running git without blocking the event loop. */
export async function getPushStatusAsync(repoPath: string, branch: string): Promise<PushInfo> {
  if (!isRepoAvailable(repoPath)) return pushInfo(PushStatus.Unknown, null);
  return runGitStepsAsync(repoPath, pushStatusSteps(branch));
}

export function getGitUserIdentity(): { name: string | null; email: string | null } {
  return {
    name: tryGlobalGitConfig('user.name'),
    email: tryGlobalGitConfig('user.email'),
  };
}

function tryGlobalGitConfig(key: string): string | null {
  try {
    const value = execFileSync('git', ['config', '--global', '--get', key], {
      encoding: 'utf-8',
    }).trim();
    return value || null;
  } catch {
    // No git config, no HOME/.gitconfig, or git not installed - all treated
    // the same: no identity to suggest.
    return null;
  }
}

export class GitManager {
  private git: SimpleGit;
  private repoPath: string;

  constructor(repoPath: string) {
    this.repoPath = repoPath;
    this.git = simpleGit(repoPath);
  }

  async getRefs() {
    const branches = await this.git.branch();
    const tags = await this.git.tag();
    return {
      branches: branches.all,
      current: branches.current,
      tags: tags.split('\n').filter(Boolean),
    };
  }

  async getCurrentBranch(): Promise<string> {
    const status = await this.git.status();
    return status.current || 'HEAD';
  }

  async getCommitSha(ref: string): Promise<string> {
    const result = await this.git.revparse([ref]);
    return result.trim();
  }

  async getDiff(base: string, head: string): Promise<string> {
    return await this.git.diff([`${base}...${head}`]);
  }

  async getFileDiff(base: string, head: string, filePath: string): Promise<string> {
    return await this.git.diff([`${base}...${head}`, '--', filePath]);
  }

  async applyPatch(patch: string): Promise<{ success: boolean; error?: string }> {
    const tmpFile = path.join('/tmp', `patch-${Date.now()}.diff`);
    fs.writeFileSync(tmpFile, patch);
    try {
      await this.git.raw(['apply', tmpFile]);
      return { success: true };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, error: errorMessage };
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  }

  async commit(message: string) {
    await this.git.add('.');
    return await this.git.commit(message);
  }

  async getCommitsBetween(
    base: string,
    head: string,
  ): Promise<
    Array<{
      sha: string;
      message: string;
      author: string;
      date: string;
    }>
  > {
    const log = await this.git.log({ from: base, to: head });
    return log.all.map((c) => ({
      sha: c.hash,
      message: c.message,
      author: c.author_name,
      date: c.date,
    }));
  }
}
