import type { KeyboardEvent } from 'react';

// Cmd+Enter (macOS) or Ctrl+Enter (elsewhere) submits a comment form from its
// textarea, mirroring GitHub's convention, without swallowing a plain Enter
// (which should still just insert a newline).
export const submitOnModEnter = (submit: () => void) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault();
    submit();
  }
};

// The modifier key for shortcuts, as macOS (⌘) or other systems (Ctrl+)
// label it. Reads navigator, so call it only from code that runs in the browser.
export const modKey = () =>
  typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform) ? '⌘' : 'Ctrl+';

// The letters that, with the modifier key, apply the markdown editor's
// formatting. KeyboardShortcuts lists them too.
export const FORMAT_SHORTCUTS = { bold: 'b', italic: 'i', code: 'e', link: 'k' } as const;
