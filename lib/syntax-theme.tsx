'use client';

import { useComputedColorScheme } from '@mantine/core';
import type { PrismTheme } from 'prism-react-renderer';
import { createContext, use, type ReactNode } from 'react';

import { githubDarkTheme, githubLightTheme } from './syntax';

const SyntaxThemeContext = createContext<PrismTheme>(githubDarkTheme);

// Provides the syntax theme for the colour scheme in use. Mantine's
// useComputedColorScheme subscribes to the OS colour scheme on every call, so
// it runs once here rather than once per highlighted line: a large diff
// renders tens of thousands of SyntaxLines.
export function SyntaxThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useComputedColorScheme('dark');
  return (
    <SyntaxThemeContext value={scheme === 'dark' ? githubDarkTheme : githubLightTheme}>
      {children}
    </SyntaxThemeContext>
  );
}

// The syntax theme from SyntaxThemeProvider; githubDarkTheme outside one.
export function useSyntaxTheme(): PrismTheme {
  return use(SyntaxThemeContext);
}
