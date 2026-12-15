import { MantineProvider } from '@mantine/core';
import type { Preview } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import '@mantine/core/styles.css';

import '../app/globals.css';
import { ConfirmProvider } from '../components/shared/ui/ConfirmDialog';
import { SyntaxThemeProvider } from '../lib/syntax-theme';
import { cssVariablesResolver, theme } from '../lib/theme';

// The providers app/layout.tsx wraps every page in. Each story gets its own
// query client, so a story's cached data doesn't reach another story. The
// toolbar's colour scheme control starts on the OS colour scheme and forces
// the one picked, as the app's Settings page can.
const preview: Preview = {
  globalTypes: {
    colorScheme: {
      description: 'Colour scheme',
      toolbar: {
        title: 'Colour scheme',
        icon: 'mirror',
        items: [
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: {
    colorScheme: window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  },
  parameters: {
    nextjs: { appDirectory: true },
    layout: 'padded',
    controls: { matchers: { color: /(background|color)$/i } },
    options: {
      // Shared building blocks first, then the pages in the order the app
      // links to them.
      storySort: {
        order: [
          'Shared',
          ['UI', 'Markdown'],
          'App shell',
          'PR list',
          'PR page',
          ['Header', 'Comments', 'Files tab', ['Diff'], 'Conversation tab'],
          'Browse',
          'Settings',
        ],
      },
    },
  },
  decorators: [
    (Story, context) => (
      <MantineProvider
        theme={theme}
        cssVariablesResolver={cssVariablesResolver}
        forceColorScheme={context.globals.colorScheme}
      >
        <NuqsTestingAdapter>
          <QueryClientProvider
            client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
          >
            <ConfirmProvider>
              <SyntaxThemeProvider>
                <Story />
              </SyntaxThemeProvider>
            </ConfirmProvider>
          </QueryClientProvider>
        </NuqsTestingAdapter>
      </MantineProvider>
    ),
  ],
};

export default preview;
