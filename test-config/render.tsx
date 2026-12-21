import { MantineProvider } from '@mantine/core';
import { ModalsProvider } from '@mantine/modals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render as rtlRender, type RenderOptions } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';

import { cssVariablesResolver, theme } from '../lib/theme';

export * from '@testing-library/react';

function Providers({ children, queryClient }: { children: ReactNode; queryClient: QueryClient }) {
  return (
    <QueryClientProvider client={queryClient}>
      <MantineProvider
        theme={theme}
        cssVariablesResolver={cssVariablesResolver}
        withCssVariables={false}
        withGlobalClasses={false}
        env="test"
      >
        <ModalsProvider>{children}</ModalsProvider>
      </MantineProvider>
    </QueryClientProvider>
  );
}

type Options = Omit<RenderOptions, 'wrapper'> & {
  // The QueryClient of the queries `ui` runs. Defaults to a new one that
  // doesn't retry a failed request.
  queryClient?: QueryClient;
};

// @testing-library/react's render, inside the QueryClientProvider,
// MantineProvider and ModalsProvider the app wraps every page in. withCssVariables and
// withGlobalClasses off leave out the <style> elements MantineProvider
// renders, so a test's container holds only what it rendered. env="test"
// turns off transitions and portals, so a Menu or Modal opens and closes
// within the event that toggles it, inside the container.
export function render(ui: ReactElement, options: Options = {}) {
  const {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    ...rest
  } = options;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Providers queryClient={queryClient}>{children}</Providers>
  );
  return rtlRender(ui, { wrapper, ...rest });
}
