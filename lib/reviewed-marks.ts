// What a reviewed-file mark stores and how it is checked and carried across a
// rebase. A mark's content_hash is the patch hash (lib/patch-hash.ts) of the
// file's changes it was made on: the file's diff in its commit for a mark on
// one commit, or over the PR's base...head for a mark on the whole PR. The
// mark stays current while those changes are the same, however the base
// under them moved.
//
// Marks made before patch hashes existed hold the file's blob hash at the
// commit (or at the PR's head). Those keep the blob comparison, until a sync
// finds them still current and converts them (see planReviewedFileMoves).

import {
  getReviewedFiles,
  setReviewedCommitMessage,
  setReviewedFile,
  type PullRequest,
  type ReviewedFile,
} from './database';
import {
  type CommitCorrespondence,
  type DiffOptions,
  getBlobHash,
  getCommitDiff,
  getCommitDiffAsync,
  getCommitMessage,
  getCommitMessageHash,
  getRefDiff,
  getRefDiffAsync,
} from './git';
import { createLimiter } from './limit';
import { PATCH_HASH_PREFIX, fileChanges, isPatchHash, type FileChange } from './patch-hash';

/** The hash of a file the diff doesn't change. */
export const NO_CHANGES_HASH = `${PATCH_HASH_PREFIX}none`;

// A commit's diff never changes, and neither does the diff between two
// commits, so each file's changes are kept per repo and range. The GET route polls
// every few seconds, and this saves a `git diff` per marked commit each time.
const CACHE_LIMIT = 500;
const cache = new Map<string, Map<string, FileChange>>();

function cachedChanges(key: string, diff: () => string): Map<string, FileChange> {
  const hit = cache.get(key);
  if (hit) return hit;
  let changes: Map<string, FileChange>;
  try {
    changes = fileChanges(diff());
  } catch {
    // The commit isn't in the repo (pruned, or never fetched here). Not
    // cached, since a fetch can bring it back.
    return new Map();
  }
  store(key, changes);
  return changes;
}

function store(key: string, changes: Map<string, FileChange>): void {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, changes);
}

// The part of a cache key that tells the diffs `options` makes apart.
const optionsKey = (options: DiffOptions) => (options.ignoreWhitespace ? '\0-w' : '');

const commitKey = (repoPath: string, sha: string, options: DiffOptions = {}) =>
  `${repoPath}\0${sha}${optionsKey(options)}`;

const rangeKey = (
  repoPath: string,
  baseCommit: string,
  headCommit: string,
  options: DiffOptions = {},
) => `${repoPath}\0${baseCommit}...${headCommit}${optionsKey(options)}`;

// At most 4 `git diff`s from prefetchFileChanges run at once, across requests.
const prefetchLimit = createLimiter(4);

/**
 * Read the changes of each commit in `commitShas` into the cache that
 * commitFileChanges and rangeFileChanges read, running `git diff` for
 * several at once without blocking the event loop. A null sha stands for
 * the PR's base...head. A commit that isn't in the repo is skipped and not
 * cached.
 */
export async function prefetchFileChanges(
  repoPath: string,
  baseCommit: string,
  headCommit: string,
  commitShas: (string | null)[],
): Promise<void> {
  await Promise.all(
    [...new Set(commitShas)].map((sha) =>
      prefetchLimit(async () => {
        const key = sha ? commitKey(repoPath, sha) : rangeKey(repoPath, baseCommit, headCommit);
        if (cache.has(key)) return;
        try {
          const diff = sha
            ? await getCommitDiffAsync(repoPath, sha)
            : await getRefDiffAsync(repoPath, baseCommit, headCommit);
          store(key, fileChanges(diff));
        } catch {
          // Not cached, since a fetch can bring the commit back.
        }
      }),
    ),
  );
}

/** The changes of each file a commit's own diff changes. */
export function commitFileChanges(
  repoPath: string,
  sha: string,
  options: DiffOptions = {},
): Map<string, FileChange> {
  return cachedChanges(commitKey(repoPath, sha, options), () =>
    getCommitDiff(repoPath, sha, options),
  );
}

/** The changes of each file the PR's base...head diff changes. */
export function rangeFileChanges(
  repoPath: string,
  baseCommit: string,
  headCommit: string,
  options: DiffOptions = {},
): Map<string, FileChange> {
  return cachedChanges(rangeKey(repoPath, baseCommit, headCommit, options), () =>
    getRefDiff(repoPath, baseCommit, headCommit, options),
  );
}

/** The patch hash of each file a commit's own diff changes. */
export function commitFileHashes(repoPath: string, sha: string): Map<string, string> {
  return hashesOf(commitFileChanges(repoPath, sha));
}

function hashesOf(changes: Map<string, FileChange>): Map<string, string> {
  return new Map([...changes].map(([path, change]) => [path, change.hash]));
}

/**
 * The changes in `filePath` a mark scoped to `commitSha` (or to the whole PR
 * when that is null) is made on, or null when that diff doesn't change the
 * file. With `options.ignoreWhitespace`, the changes that `git diff -w` shows
 * there, which no mark is made on.
 */
export function markChange(
  repoPath: string,
  baseCommit: string,
  headCommit: string,
  commitSha: string | null,
  filePath: string,
  options: DiffOptions = {},
): FileChange | null {
  const changes = commitSha
    ? commitFileChanges(repoPath, commitSha, options)
    : rangeFileChanges(repoPath, baseCommit, headCommit, options);
  return changes.get(filePath) ?? null;
}

/**
 * The content_hash a mark on `filePath` gets now: scoped to `commitSha`, or
 * to the whole PR when that is null.
 */
export function markHash(
  repoPath: string,
  baseCommit: string,
  headCommit: string,
  commitSha: string | null,
  filePath: string,
): string {
  return markChange(repoPath, baseCommit, headCommit, commitSha, filePath)?.hash ?? NO_CHANGES_HASH;
}

/**
 * Mark `filePath` reviewed, scoped to `commitSha` or to the whole PR when
 * that is null, storing the patch hash and diff text of its changes there.
 */
export function markFileReviewed(
  pr: PullRequest,
  filePath: string,
  commitSha: string | null,
): void {
  const change = markChange(pr.repo_path, pr.base_commit, pr.head_commit, commitSha, filePath);
  setReviewedFile(pr.uuid, filePath, commitSha, change?.hash ?? NO_CHANGES_HASH, change?.diff);
}

/** Mark a commit's message reviewed. Returns false when the commit doesn't resolve. */
export function markCommitMessageReviewed(pr: PullRequest, commitSha: string): boolean {
  const message = getCommitMessage(pr.repo_path, commitSha);
  const hash = getCommitMessageHash(pr.repo_path, commitSha);
  if (message === null || hash === null) return false;
  setReviewedCommitMessage(pr.uuid, commitSha, hash, message);
  return true;
}

/**
 * Mark a whole commit reviewed: its message and every file its own diff
 * changes. Returns the paths of the files marked.
 */
export function markCommitReviewed(pr: PullRequest, commitSha: string): string[] {
  const changes = commitFileChanges(pr.repo_path, commitSha);
  for (const [filePath, change] of changes) {
    setReviewedFile(pr.uuid, filePath, commitSha, change.hash, change.diff);
  }
  markCommitMessageReviewed(pr, commitSha);
  return [...changes.keys()];
}

// The blob comparison of a mark made before patch hashes. 'deleted' stood in
// for a file missing at the commit.
function legacyMarkCurrent(repoPath: string, ref: string, mark: ReviewedFile): boolean {
  return (getBlobHash(repoPath, ref, mark.file_path) ?? 'deleted') === mark.content_hash;
}

/** Whether a mark still matches the changes it was made on. */
export function isMarkCurrent(
  repoPath: string,
  baseCommit: string,
  headCommit: string,
  mark: ReviewedFile,
): boolean {
  if (!isPatchHash(mark.content_hash)) {
    return legacyMarkCurrent(repoPath, mark.commit_sha ?? headCommit, mark);
  }
  return (
    markHash(repoPath, baseCommit, headCommit, mark.commit_sha, mark.file_path) ===
    mark.content_hash
  );
}

export interface ReviewedFileMove {
  filePath: string;
  fromCommitSha: string | null;
  toCommitSha: string | null;
  contentHash: string;
  /** The diff the mark was made on, for a blob-hash mark converted by this move. */
  diff?: string;
}

export interface SyncRange {
  oldBase: string;
  oldHead: string;
  newBase: string;
  newHead: string;
}

/**
 * Where each of a PR's reviewed-file marks goes after a sync rewrote its
 * commits:
 *
 * - A mark on an old commit goes to the new commit whose diff of the file
 *   has the mark's patch hash: the commit it matched (`correspondence`), or
 *   else the first new commit that has it. A commit split in two leaves
 *   its file marks on whichever part took each file's changes. Failing
 *   that, a mark goes to the commit its own matched to, where it reads as
 *   not current, and a mark on a commit that matched nothing stays put.
 * - A mark on the whole PR stays where it is.
 *
 * A blob-hash mark that was current before the sync is converted to the
 * patch hash of the changes it was made on, then placed the same way.
 * One that wasn't keeps its blob hash and only follows its commit.
 *
 * `range` is null when the sync has no old range to compare (the autosquash
 * preview's commits), and leaves marks on the whole PR alone.
 */
export function planReviewedFileMoves(
  prUuid: string,
  repoPath: string,
  correspondence: CommitCorrespondence,
  range: SyncRange | null,
): ReviewedFileMove[] {
  const { matched, unmatched, newShas } = correspondence;
  const synced = new Set([...matched.keys(), ...unmatched]);
  const moves: ReviewedFileMove[] = [];

  for (const mark of getReviewedFiles(prUuid)) {
    const legacy = !isPatchHash(mark.content_hash);

    if (mark.commit_sha === null) {
      if (!range || !legacy || !legacyMarkCurrent(repoPath, range.oldHead, mark)) continue;
      const change = markChange(repoPath, range.oldBase, range.oldHead, null, mark.file_path);
      moves.push({
        filePath: mark.file_path,
        fromCommitSha: null,
        toCommitSha: null,
        contentHash: change?.hash ?? NO_CHANGES_HASH,
        diff: change?.diff,
      });
      continue;
    }

    const oldSha = mark.commit_sha;
    if (!synced.has(oldSha)) continue;

    // The patch hash of the changes the mark was made on, if known.
    let hash: string | null = mark.content_hash;
    let convertedDiff: string | undefined;
    if (legacy) {
      const change = legacyMarkCurrent(repoPath, oldSha, mark)
        ? commitFileChanges(repoPath, oldSha).get(mark.file_path)
        : undefined;
      hash = change?.hash ?? null;
      convertedDiff = change?.diff;
    }

    const counterpart = matched.get(oldSha) ?? null;
    const hasChanges = (sha: string) =>
      commitFileHashes(repoPath, sha).get(mark.file_path) === hash;
    let target = counterpart;
    if (hash !== null && hash !== NO_CHANGES_HASH && !(target && hasChanges(target))) {
      target = newShas.find(hasChanges) ?? counterpart;
    }
    if (target === null) continue;

    const contentHash = hash ?? mark.content_hash;
    if (target === oldSha && contentHash === mark.content_hash) continue;
    moves.push({
      filePath: mark.file_path,
      fromCommitSha: oldSha,
      toCommitSha: target,
      contentHash,
      diff: convertedDiff,
    });
  }
  return moves;
}
