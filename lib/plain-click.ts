import type { MouseEvent } from 'react';

// Whether a click navigates the current tab: a left click without a modifier
// key, which would open the link in a new tab or window.
export const isPlainLeftClick = (e: MouseEvent) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
