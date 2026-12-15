import { MantineProvider } from '@mantine/core';
import { ModalsProvider } from '@mantine/modals';
import { render as rtlRender, type RenderOptions } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';

import { cssVariablesResolver, theme } from '../lib/theme';

export * from '@testing-library/react';

function Providers({ children }: { children: ReactNode }) {
  return (
    <MantineProvider
      theme={theme}
      cssVariablesResolver={cssVariablesResolver}
      withCssVariables={false}
      withGlobalClasses={false}
    >
      <ModalsProvider>{children}</ModalsProvider>
    </MantineProvider>
  );
}

// @testing-library/react's render, inside the MantineProvider and
// ModalsProvider the app wraps every page in. withCssVariables and
// withGlobalClasses off leave out the <style> elements MantineProvider
// renders, so a test's container holds only what it rendered.
export function render(ui: ReactElement, options?: Omit<RenderOptions, 'wrapper'>) {
  return rtlRender(ui, { wrapper: Providers, ...options });
}
