import { createHash } from 'crypto';

import { fileDiffText, splitDiffFiles, type DiffFileSection } from './diff';
import { ChangeType } from './enum';

/**
 * Marks a reviewed_files.content_hash as a patch hash. Marks made before
 * patch hashes existed hold a 40-character blob hash instead.
 */
export const PATCH_HASH_PREFIX = 'patch:';

export function isPatchHash(hash: string): boolean {
  return hash.startsWith(PATCH_HASH_PREFIX);
}

// The extended header lines that change what a diff does to a file, rather
// than which blobs it happens to run between.
const MODE_PREFIXES = ['new file mode ', 'deleted file mode ', 'old mode ', 'new mode '];

/**
 * A hash of one file's changes, computed like `git patch-id --stable`: hunk
 * headers (and so line numbers) and blob hashes are left out, and so is
 * whitespace unless `keepWhitespace` is set. Two diffs of a file get the
 * same hash when they make the same changes, also when the base under them
 * moved. A change with no hunks (binary content, a mode change) keeps its
 * `index` line, which is all that tells two such changes apart.
 */
function sectionHash(section: DiffFileSection, keepWhitespace = false): string {
  const { info, header, hunkLines } = section;
  const parts: string[] = [info.changeType];
  if (info.changeType === ChangeType.Renamed) parts.push(info.oldPath ?? '');
  for (const line of header) {
    if (MODE_PREFIXES.some((prefix) => line.startsWith(prefix))) parts.push(line);
    if (hunkLines.length === 0 && line.startsWith('index ')) parts.push(line);
  }
  for (const line of hunkLines) {
    if (line.startsWith('@@')) continue;
    // An empty line is no hunk line (each starts with ' ', '+', '-' or '\\'),
    // only the final newline some diffs end with.
    if (keepWhitespace) {
      if (line) parts.push(line);
      continue;
    }
    const stripped = line.replace(/\s+/g, '');
    if (stripped) parts.push(stripped);
  }
  return PATCH_HASH_PREFIX + createHash('sha1').update(parts.join('\n'), 'utf-8').digest('hex');
}

/** Each file in a unified diff, by its (new) path, with its patch hash. */
export function filePatchHashes(diff: string, keepWhitespace = false): Map<string, string> {
  return new Map(
    splitDiffFiles(diff).map((section) => [
      section.info.path,
      sectionHash(section, keepWhitespace),
    ]),
  );
}

/** One file's changes in a diff: their patch hash, ignoring whitespace, and their diff text. */
export interface FileChange {
  hash: string;
  diff: string;
}

/** Each file in a unified diff, by its (new) path, with its patch hash and diff text. */
export function fileChanges(diff: string): Map<string, FileChange> {
  return new Map(
    splitDiffFiles(diff).map((section) => [
      section.info.path,
      { hash: sectionHash(section), diff: fileDiffText(section) },
    ]),
  );
}

/**
 * Whether two diffs make the same changes to the same files, ignoring line
 * numbers - so a PR rebased onto a base that moved the lines around its
 * changes still has the same changes. Unlike reviewed-file marks, whitespace
 * counts: an indentation change can change what code does.
 */
export function sameChanges(before: string, after: string): boolean {
  const a = filePatchHashes(before, true);
  const b = filePatchHashes(after, true);
  if (a.size !== b.size) return false;
  for (const [path, hash] of a) {
    if (b.get(path) !== hash) return false;
  }
  return true;
}
