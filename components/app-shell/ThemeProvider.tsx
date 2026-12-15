'use client';

import { MantineProvider } from '@mantine/core';
import type { ReactNode } from 'react';

import { SyntaxThemeProvider } from '@/lib/syntax-theme';
import { cssVariablesResolver, theme } from '@/lib/theme';

// MantineProvider with the app's theme, and SyntaxThemeProvider for
// highlighted code. A client component because the theme's
// cssVariablesResolver is a function, which app/layout.tsx, a server
// component, cannot pass to a client component.
export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <MantineProvider
      theme={theme}
      cssVariablesResolver={cssVariablesResolver}
      defaultColorScheme="auto"
    >
      <SyntaxThemeProvider>{children}</SyntaxThemeProvider>
    </MantineProvider>
  );
}
