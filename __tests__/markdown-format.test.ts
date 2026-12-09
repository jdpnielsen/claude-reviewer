/**
 * Tests for the toolbar's text transforms (lib/markdown-format.ts): each
 * describes one replacement plus where the selection lands, and wrapping or
 * prefixing text that already has the markup takes it off again.
 */
import { applyEdit, insertLink, toggleLinePrefix, wrapSelection } from '@/lib/markdown-format';
import type { Selection, TextEdit } from '@/lib/markdown-format';

/** Apply an edit and render the result with the selection marked as « ». */
function run(sel: Selection, fn: (s: Selection) => TextEdit): string {
  const edit = fn(sel);
  const out = applyEdit(sel.value, edit);
  return (
    out.slice(0, edit.selectionStart) +
    '«' +
    out.slice(edit.selectionStart, edit.selectionEnd) +
    '»' +
    out.slice(edit.selectionEnd)
  );
}

/** Build a Selection from text with the selection marked as « ». */
function sel(marked: string): Selection {
  const start = marked.indexOf('«');
  const end = marked.indexOf('»') - 1;
  return { value: marked.replace('«', '').replace('»', ''), start, end };
}

const bold = (s: Selection) => wrapSelection(s, '**', '**', 'bold');

describe('wrapSelection', () => {
  test('wraps the selected text and keeps it selected', () => {
    expect(run(sel('a «word» b'), bold)).toBe('a **«word»** b');
  });

  test('with nothing selected, inserts a selected placeholder', () => {
    expect(run(sel('a «» b'), bold)).toBe('a **«bold»** b');
  });

  test('unwraps text that is already wrapped', () => {
    expect(run(sel('a **«word»** b'), bold)).toBe('a «word» b');
  });
});

describe('insertLink', () => {
  test('selected text becomes the link text, with the url selected', () => {
    expect(run(sel('see «docs» here'), insertLink)).toBe('see [docs](«url») here');
  });

  test('with nothing selected, the link text placeholder is selected', () => {
    expect(run(sel('see «» here'), insertLink)).toBe('see [«text»](url) here');
  });
});

describe('toggleLinePrefix', () => {
  test('prefixes every line the selection touches', () => {
    expect(run(sel('o«ne\ntw»o\nthree'), (s) => toggleLinePrefix(s, '- '))).toBe(
      '«- one\n- two»\nthree',
    );
  });

  test('removes the prefix when every line already has it', () => {
    expect(run(sel('«- one\n- two»'), (s) => toggleLinePrefix(s, '- '))).toBe('«one\ntwo»');
  });

  test('numbers an ordered list and leaves blank lines alone', () => {
    expect(run(sel('«a\n\nb\nc»'), (s) => toggleLinePrefix(s, 'ordered'))).toBe(
      '«1. a\n\n2. b\n3. c»',
    );
  });

  test('removes ordered numbering', () => {
    expect(run(sel('«1. a\n2. b»'), (s) => toggleLinePrefix(s, 'ordered'))).toBe('«a\nb»');
  });

  test('a bare caret stays a caret, shifted past the new prefix', () => {
    expect(run(sel('x\nit«»em'), (s) => toggleLinePrefix(s, '### '))).toBe('x\n### it«»em');
  });

  test('a caret on an empty line ends up after the prefix', () => {
    expect(run(sel('x\n«»'), (s) => toggleLinePrefix(s, '- [ ] '))).toBe('x\n- [ ] «»');
  });

  test('a selection ending just after a newline does not reach the next line', () => {
    expect(run(sel('«one\n»two'), (s) => toggleLinePrefix(s, '> '))).toBe('«> one»\ntwo');
  });
});
