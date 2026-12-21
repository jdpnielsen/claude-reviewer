import { ChangeType } from './enum';

export interface DiffFileInfo {
  path: string;
  oldPath?: string;
  changeType: ChangeType;
  additions: number;
  deletions: number;
}

/** One file's part of a unified diff. */
export interface DiffFileSection {
  info: DiffFileInfo;
  /** Git's extended header lines (mode, rename, index), without `diff --git`. */
  header: string[];
  /** Every line from the first `@@` on. */
  hunkLines: string[];
}

/** One file's section of a diff as unified diff text, `diff --git` line included. */
export function fileDiffText(section: DiffFileSection): string {
  const { info, header, hunkLines } = section;
  const lines = [
    `diff --git a/${info.oldPath ?? info.path} b/${info.path}`,
    ...header,
    ...hunkLines,
  ];
  return lines.join('\n').trimEnd();
}

// Parses a unified diff (as produced by getCommitDiff/getRefDiff/getLatestDiff)
// into per-file info - shared by anything that needs to know which files a
// diff touches, rather than each caller re-deriving its own `diff --git a/X
// b/Y` header regex.
export function parseDiffFiles(diff: string): DiffFileInfo[] {
  return splitDiffFiles(diff).map((section) => section.info);
}

// parseDiffFiles, keeping each file's lines alongside its info.
export function splitDiffFiles(diff: string): DiffFileSection[] {
  const sections: DiffFileSection[] = [];

  // Split by diff headers
  const diffParts = diff.split(/^diff --git /m).filter(Boolean);

  for (const part of diffParts) {
    const lines = part.split('\n');
    const headerLine = lines[0];

    // Git's extended header - mode, rename, index lines - is everything above
    // the first hunk. Only that part says what happened to the file; below
    // it, a content row can contain any text at all, including a line that
    // reads "new file mode" or starts with "+++".
    const firstHunk = lines.findIndex((l) => l.startsWith('@@'));
    const header = firstHunk < 0 ? lines.slice(1) : lines.slice(1, firstHunk);
    const hunkLines = firstHunk < 0 ? [] : lines.slice(firstHunk);
    const headerValue = (prefix: string) =>
      header.find((l) => l.startsWith(prefix))?.slice(prefix.length);

    // `rename from`/`rename to` are unambiguous; the `a/X b/Y` line can't be
    // split reliably when a path itself contains " b/".
    const pathMatch = headerLine.match(/a\/(.+?) b\/(.+)/);
    const renameFrom = headerValue('rename from ');
    const renameTo = headerValue('rename to ');
    if (!pathMatch && !(renameFrom && renameTo)) continue;

    const oldPath = renameFrom ?? pathMatch![1];
    const newPath = renameTo ?? pathMatch![2];

    let changeType: ChangeType = ChangeType.Modified;
    if (headerValue('new file mode ') !== undefined) {
      changeType = ChangeType.Added;
    } else if (headerValue('deleted file mode ') !== undefined) {
      changeType = ChangeType.Deleted;
    } else if (oldPath !== newPath) {
      changeType = ChangeType.Renamed;
    }

    // Inside a hunk every row is exactly one of context/+/-, so a row that
    // starts "+++" is an added line whose text starts "++".
    let additions = 0;
    let deletions = 0;
    for (const line of hunkLines) {
      if (line.startsWith('+')) {
        additions++;
      } else if (line.startsWith('-')) {
        deletions++;
      }
    }

    sections.push({
      info: {
        path: newPath,
        oldPath: changeType === ChangeType.Renamed ? oldPath : undefined,
        changeType,
        additions,
        deletions,
      },
      header,
      hunkLines,
    });
  }

  return sections;
}

/** A diff with whitespace-only changes left out, as withoutWhitespaceChanges returns it. */
export type WhitespaceHiddenDiff = {
  /** The diff text, with a section for every file of the full diff. */
  diff: string;
  /** The files whose changes are all whitespace: their sections have no hunks. */
  whitespaceOnlyPaths: string[];
};

/**
 * `fullDiff` with each file's section replaced by its section in
 * `ignoringDiff`, the same range diffed with `git diff -w`. A file that is not
 * in `ignoringDiff`, because its changes are all whitespace, keeps its header
 * without its hunks, so the result has a section for every file.
 */
export function withoutWhitespaceChanges(
  fullDiff: string,
  ignoringDiff: string,
): WhitespaceHiddenDiff {
  const ignoring = new Map(splitDiffFiles(ignoringDiff).map((s) => [s.info.path, s]));
  const whitespaceOnlyPaths: string[] = [];
  const sections = splitDiffFiles(fullDiff).map((section) => {
    const shown = ignoring.get(section.info.path);
    if (shown) return shown;
    if (section.hunkLines.length === 0) return section;
    whitespaceOnlyPaths.push(section.info.path);
    return { ...section, hunkLines: [] };
  });
  return { diff: sections.map(fileDiffText).join('\n'), whitespaceOnlyPaths };
}
