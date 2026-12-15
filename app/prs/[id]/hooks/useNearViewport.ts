'use client';

import { type RefObject, useEffect, useState } from 'react';

// How far above or below the visible area an element counts as near it, so
// it has rendered before it scrolls into view.
const MARGIN_PX = 1500;

// Whether `ref`'s element has come within MARGIN_PX of the visible part of its
// nearest scrolling ancestor, or of the viewport when no ancestor scrolls.
// Stays true once it has, and becomes true when `force` is set. Where
// IntersectionObserver doesn't exist, as in jsdom, it becomes true after the
// first render.
export function useNearViewport(ref: RefObject<Element | null>, force = false): boolean {
  const [near, setNear] = useState(false);
  if (force && !near) setNear(true);

  useEffect(() => {
    const element = ref.current;
    if (near || !element) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { root: scrollingAncestor(element), rootMargin: `${MARGIN_PX}px 0px` },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near, ref]);

  return near;
}

// The nearest ancestor of `element` that scrolls vertically, or null when none
// does.
export function scrollingAncestor(element: Element): Element | null {
  for (let el = element.parentElement; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if (overflowY === 'auto' || overflowY === 'scroll') return el;
  }
  return null;
}
