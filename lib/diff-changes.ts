// The changes in one file's diff, each of which a reviewer can mark reviewed.
// A change is a run of removed and added rows with no unchanged row between
// them. A hunk can contain several changes, and git merges or splits hunks
// when an edit lands near another, so a change keeps its key where a hunk
// would not.
//
// Used by the server, to store and compare reviewed changes, and by the
// browser, to place each change's ChangeReviewedToggle: both index changes
// the same way.

/** One change in a file's diff. */
export type DiffChange = {
  /** The index of the change's first row in the file's diff lines. */
  start: number;
  /** The index of its last row. */
  end: number;
  /**
   * The change's rows, with the unchanged row above and below it when the
   * diff has one, joined by newlines. Stored as a reviewed change's text.
   */
  text: string;
};

function isChangeRow(line: string): boolean {
  return line.startsWith('+') || line.startsWith('-');
}

function isContextRow(line: string): boolean {
  return line.startsWith(' ');
}

/**
 * The changes in a file's diff lines, from its first `@@` row on (as
 * parseFileDiff returns them, or a DiffFileSection's hunkLines). A
 * `\ No newline at end of file` row belongs to the change it follows.
 */
export function diffChanges(lines: readonly string[]): DiffChange[] {
  const changes: DiffChange[] = [];
  let i = 0;
  while (i < lines.length) {
    if (!isChangeRow(lines[i])) {
      i++;
      continue;
    }
    const start = i;
    while (i < lines.length && (isChangeRow(lines[i]) || lines[i].startsWith('\\'))) i++;
    const end = i - 1;
    const above = start > 0 && isContextRow(lines[start - 1]) ? [lines[start - 1]] : [];
    const below = i < lines.length && isContextRow(lines[i]) ? [lines[i]] : [];
    changes.push({ start, end, text: [...above, ...lines.slice(start, i), ...below].join('\n') });
  }
  return changes;
}

/**
 * The key two changes share when they contain the same edit next to the same
 * lines: the change's text without its whitespace, keeping each row's
 * prefix. A change stays reviewed while their keys match.
 */
export function changeKey(text: string): string {
  return text
    .split('\n')
    .map((line) => line.slice(0, 1) + line.slice(1).replace(/\s+/g, ''))
    .join('\n');
}

/** The lines of a file's diff text from its first `@@` row on, or none without one. */
export function hunkLinesOf(fileDiff: string): string[] {
  const lines = fileDiff.split('\n');
  const firstHunk = lines.findIndex((l) => l.startsWith('@@'));
  return firstHunk < 0 ? [] : lines.slice(firstHunk);
}

/** The keys of the changes in a file's diff text, which may start with its headers. */
export function diffChangeKeys(fileDiff: string): string[] {
  return diffChanges(hunkLinesOf(fileDiff)).map((c) => changeKey(c.text));
}

/** The lines a change removes and adds, as `[first, last + 1)` ranges of line numbers. */
type ChangeSpan = { removed: [number, number]; added: [number, number] };

const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)/;

// The span of each change in `lines`, in diffChanges order.
function changeSpans(lines: readonly string[]): ChangeSpan[] {
  const spans: ChangeSpan[] = [];
  let oldLine = 0;
  let newLine = 0;
  let current: ChangeSpan | null = null;
  for (const line of lines) {
    const header = line.match(HUNK_HEADER);
    if (header) {
      oldLine = Number(header[1]);
      newLine = Number(header[2]);
      current = null;
    } else if (isChangeRow(line)) {
      if (!current) {
        current = { removed: [oldLine, oldLine], added: [newLine, newLine] };
        spans.push(current);
      }
      if (line.startsWith('-')) current.removed[1] = ++oldLine;
      else current.added[1] = ++newLine;
    } else if (!line.startsWith('\\')) {
      oldLine++;
      newLine++;
      current = null;
    }
  }
  return spans;
}

// Whether two ranges share a line. An empty range shares none.
const overlaps = ([a, b]: [number, number], [c, d]: [number, number]) =>
  a < b && c < d && a < d && c < b;

/**
 * For each change in `shownLines`, a diff of a file with fewer changes (such
 * as `git diff -w` leaves), the indexes of the changes in `fullLines`, the
 * same file's full diff, that remove or add any of the same lines.
 */
export function overlappingChanges(
  fullLines: readonly string[],
  shownLines: readonly string[],
): number[][] {
  const full = changeSpans(fullLines);
  return changeSpans(shownLines).map((shown) =>
    full.flatMap((f, i) =>
      overlaps(shown.removed, f.removed) || overlaps(shown.added, f.added) ? [i] : [],
    ),
  );
}
