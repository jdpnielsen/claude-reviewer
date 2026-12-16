import '@testing-library/jest-dom/vitest';

// jsdom doesn't implement ResizeObserver, and it does no layout, so there are
// no resizes to report anyway. Components that observe an element (e.g.
// Spoiler in CollapsibleDescription measuring its content) would otherwise
// throw on mount. Tests that need a specific size replace ResizeObserver with
// one that reports it.
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

// jsdom doesn't implement matchMedia, which Mantine reads for the OS colour
// scheme and .storybook/preview.tsx reads for the toolbar's starting colour
// scheme. It reports that no media query matches.
if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

// jsdom doesn't implement scrollIntoView, which Spotlight calls on the
// selected action as the arrow keys move the selection.
if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}
