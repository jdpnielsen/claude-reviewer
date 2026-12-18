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

// The app's own shortcuts, in the notation of Mantine's useHotkeys.
// KeyboardShortcuts and the command palette list them with formatHotkey.
export const HOTKEYS = {
  commandPalette: 'mod+k',
  keyboardShortcuts: 'shift+?',
  nextFile: 'j',
  previousFile: 'k',
  toggleFile: 'o',
  fileReviewed: 'v',
  commitReviewed: 'shift+v',
  messageReviewed: 'm',
  previousCommit: 'u',
  nextCommit: 'i',
  previousPR: ',',
  nextPR: '.',
} as const;

// A useHotkeys combination as the keys to press, for example "mod+k" as
// ["⌘", "K"] on macOS and ["Ctrl", "K"] elsewhere, and "esc" as ["Esc"]. "shift+?" is just "?",
// since "?" is typed with Shift.
export const formatHotkey = (hotkey: string): string[] =>
  hotkey
    .split('+')
    .filter((key, _, keys) => !(key === 'shift' && keys.includes('?')))
    .map((key) =>
      key === 'mod'
        ? modKey().replace(/\+$/, '')
        : key === 'shift'
          ? 'Shift'
          : key.length === 1
            ? key.toUpperCase()
            : key[0].toUpperCase() + key.slice(1),
    );

// A useHotkeys combination as one string, for a tooltip: "⌘K" on macOS,
// "Ctrl+K" elsewhere.
export const hotkeyLabel = (hotkey: string): string =>
  formatHotkey(hotkey).join('+').replace('⌘+', '⌘');
