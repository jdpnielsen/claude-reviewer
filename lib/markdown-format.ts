// Pure text transforms behind MarkdownEditor's toolbar and shortcuts. Each
// takes the textarea's value and selection and describes one replacement -
// the range to overwrite, what goes there, and where the selection lands
// afterwards - rather than returning a whole new string, so the editor can
// apply it as a single native insertion and keep the browser's undo stack.

export interface TextEdit {
  from: number;
  to: number;
  insert: string;
  selectionStart: number;
  selectionEnd: number;
}

export interface Selection {
  value: string;
  start: number;
  end: number;
}

export function applyEdit(value: string, edit: TextEdit): string {
  return value.slice(0, edit.from) + edit.insert + value.slice(edit.to);
}

/**
 * Surround the selection with `before`/`after` (bold, italic, inline code).
 * With nothing selected, `placeholder` is inserted and selected so typing
 * replaces it. Applying the same wrap to already-wrapped text removes it,
 * so the button toggles.
 */
export function wrapSelection(
  { value, start, end }: Selection,
  before: string,
  after: string,
  placeholder: string,
): TextEdit {
  const selected = value.slice(start, end);
  const isWrapped =
    start >= before.length &&
    value.slice(start - before.length, start) === before &&
    value.slice(end, end + after.length) === after;
  if (isWrapped) {
    const from = start - before.length;
    return {
      from,
      to: end + after.length,
      insert: selected,
      selectionStart: from,
      selectionEnd: from + selected.length,
    };
  }
  const text = selected || placeholder;
  return {
    from: start,
    to: end,
    insert: before + text + after,
    selectionStart: start + before.length,
    selectionEnd: start + before.length + text.length,
  };
}

/**
 * Turn the selection into `[text](url)`. Selected text becomes the link text
 * and `url` is left selected to type over; with no selection, the link text
 * placeholder is selected instead.
 */
export function insertLink({ value, start, end }: Selection): TextEdit {
  const selected = value.slice(start, end);
  const text = selected || 'text';
  const insert = `[${text}](url)`;
  if (selected) {
    const urlStart = start + text.length + 3;
    return { from: start, to: end, insert, selectionStart: urlStart, selectionEnd: urlStart + 3 };
  }
  return { from: start, to: end, insert, selectionStart: start + 1, selectionEnd: start + 5 };
}

const ORDERED_PREFIX = /^\d+\. /;

/**
 * Add a line prefix (heading, quote, list marker) to every line the selection
 * touches, or remove it if every non-blank line already has it. `prefix`
 * 'ordered' numbers the lines 1., 2., ... The whole block ends up selected.
 */
export function toggleLinePrefix(
  { value, start, end }: Selection,
  prefix: string | 'ordered',
): TextEdit {
  const from = value.lastIndexOf('\n', start - 1) + 1;
  // A selection ending right after a newline (triple-click, shift+down) hasn't
  // really reached into the next line, so that line is left alone.
  const effectiveEnd = end > start && value[end - 1] === '\n' ? end - 1 : end;
  const lineEnd = value.indexOf('\n', effectiveEnd);
  const to = lineEnd === -1 ? value.length : lineEnd;
  const lines = value.slice(from, to).split('\n');

  const has = (line: string) =>
    prefix === 'ordered' ? ORDERED_PREFIX.test(line) : line.startsWith(prefix);
  const nonBlank = lines.filter((l) => l.trim() !== '');
  const removing = nonBlank.length > 0 && nonBlank.every(has);

  let n = 0;
  const insert = lines
    .map((line) => {
      if (removing) {
        return prefix === 'ordered' ? line.replace(ORDERED_PREFIX, '') : line.slice(prefix.length);
      }
      // Blank lines inside a multi-line selection stay blank rather than
      // becoming empty list items.
      if (line.trim() === '' && lines.length > 1) return line;
      return (prefix === 'ordered' ? `${++n}. ` : prefix) + line;
    })
    .join('\n');

  // A bare caret stays a caret, shifted with its line's text, so "- " on an
  // empty line leaves you typing the item. A real selection grows (or
  // shrinks) to cover the whole rewritten block.
  if (start === end) {
    const caret = Math.max(from, start + insert.length - (to - from));
    return { from, to, insert, selectionStart: caret, selectionEnd: caret };
  }
  return { from, to, insert, selectionStart: from, selectionEnd: from + insert.length };
}
