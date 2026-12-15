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

import { getReviewedFiles, type ReviewedFile } from './database';
import { type CommitCorrespondence, getBlobHash, getCommitDiff, getRefDiff } from './git';
import { PATCH_HASH_PREFIX, filePatchHashes, isPatchHash } from './patch-hash';

/** The hash of a file the diff doesn't change. */
export const NO_CHANGES_HASH = `${PATCH_HASH_PREFIX}none`;

// A commit's diff never changes, and neither does the diff between two
// commits, so the hashes are kept per repo and range. The GET route polls
// every few seconds, and this saves a `git diff` per marked commit each time.
const CACHE_LIMIT = 500;
const cache = new Map<string, Map<string, string>>();

function cachedHashes(key: string, diff: () => string): Map<string, string> {
  const hit = cache.get(key);
  if (hit) return hit;
  let hashes: Map<string, string>;
  try {
    hashes = filePatchHashes(diff());
  } catch {
    // The commit isn't in the repo (pruned, or never fetched here). Not
    // cached, since a fetch can bring it back.
    return new Map();
  }
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, hashes);
  return hashes;
}

/** The patch hash of each file a commit's own diff changes. */
export function commitFileHashes(repoPath: string, sha: string): Map<string, string> {
  return cachedHashes(`${repoPath}\0${sha}`, () => getCommitDiff(repoPath, sha));
}

/** The patch hash of each file the PR's base...head diff changes. */
export function rangeFileHashes(
  repoPath: string,
  baseCommit: string,
  headCommit: string,
): Map<string, string> {
  return cachedHashes(`${repoPath}\0${baseCommit}...${headCommit}`, () =>
    getRefDiff(repoPath, baseCommit, headCommit),
  );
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
  const hashes = commitSha
    ? commitFileHashes(repoPath, commitSha)
    : rangeFileHashes(repoPath, baseCommit, headCommit);
  return hashes.get(filePath) ?? NO_CHANGES_HASH;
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
      moves.push({
        filePath: mark.file_path,
        fromCommitSha: null,
        toCommitSha: null,
        contentHash: markHash(repoPath, range.oldBase, range.oldHead, null, mark.file_path),
      });
      continue;
    }

    const oldSha = mark.commit_sha;
    if (!synced.has(oldSha)) continue;

    // The patch hash of the changes the mark was made on, if known.
    let hash: string | null = mark.content_hash;
    if (legacy) {
      hash = legacyMarkCurrent(repoPath, oldSha, mark)
        ? (commitFileHashes(repoPath, oldSha).get(mark.file_path) ?? null)
        : null;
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
    });
  }
  return moves;
}
