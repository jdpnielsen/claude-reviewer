'use client';

import { MantineProvider } from '@mantine/core';
import { ModalsProvider } from '@mantine/modals';
import { NavigationProgress } from '@mantine/nprogress';
import type { ReactNode } from 'react';

import { SyntaxThemeProvider } from '@/lib/syntax-theme';
import { cssVariablesResolver, theme } from '@/lib/theme';

// MantineProvider with the app's theme, ModalsProvider for lib/confirm,
// NavigationProgress for the bar useFetchProgress shows, and
// SyntaxThemeProvider for highlighted code.
// A client component because the theme's cssVariablesResolver is a function,
// which app/layout.tsx, a server component, cannot pass to a client
// component.
export function MantineProviders({ children }: { children: ReactNode }) {
  return (
    <MantineProvider
      theme={theme}
      cssVariablesResolver={cssVariablesResolver}
      defaultColorScheme="auto"
    >
      <NavigationProgress size={2} />
      <ModalsProvider>
        <SyntaxThemeProvider>{children}</SyntaxThemeProvider>
      </ModalsProvider>
    </MantineProvider>
  );
}
