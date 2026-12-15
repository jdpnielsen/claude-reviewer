import { createHash } from 'crypto';

import { splitDiffFiles, type DiffFileSection } from './diff';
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
 * headers (and so line numbers), blob hashes and whitespace are left out.
 * Two diffs of a file get the same hash when they make the same changes,
 * also when the base under them moved. A change with no hunks (binary
 * content, a mode change) keeps its `index` line, which is all that tells
 * two such changes apart.
 */
function sectionHash(section: DiffFileSection): string {
  const { info, header, hunkLines } = section;
  const parts: string[] = [info.changeType];
  if (info.changeType === ChangeType.Renamed) parts.push(info.oldPath ?? '');
  for (const line of header) {
    if (MODE_PREFIXES.some((prefix) => line.startsWith(prefix))) parts.push(line);
    if (hunkLines.length === 0 && line.startsWith('index ')) parts.push(line);
  }
  for (const line of hunkLines) {
    if (line.startsWith('@@')) continue;
    const stripped = line.replace(/\s+/g, '');
    if (stripped) parts.push(stripped);
  }
  return PATCH_HASH_PREFIX + createHash('sha1').update(parts.join('\n'), 'utf-8').digest('hex');
}

/** Each file in a unified diff, by its (new) path, with its patch hash. */
export function filePatchHashes(diff: string): Map<string, string> {
  return new Map(splitDiffFiles(diff).map((section) => [section.info.path, sectionHash(section)]));
}
