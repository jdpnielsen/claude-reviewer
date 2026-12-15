'use client';

import { useCallback } from 'react';

// A callback ref that sets the CSS variable `name` on the document element to
// the element's height in px, and keeps it updated as the height changes.
// Removes the variable when the element unmounts. Does nothing where
// ResizeObserver doesn't exist, as in jsdom.
export function useHeightVariable(name: string) {
  return useCallback(
    (element: HTMLElement | null) => {
      if (!element || typeof ResizeObserver === 'undefined') return;
      const root = document.documentElement;
      const observer = new ResizeObserver(() => {
        root.style.setProperty(name, `${element.offsetHeight}px`);
      });
      observer.observe(element);
      return () => {
        observer.disconnect();
        root.style.removeProperty(name);
      };
    },
    [name],
  );
}
