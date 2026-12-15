import type { Preview } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import '../app/globals.css';
import { ConfirmProvider } from '../components/ConfirmDialog';

// The providers app/layout.tsx wraps every page in. Each story gets its own
// query client, so a story's cached data doesn't reach another story.
const preview: Preview = {
  parameters: {
    nextjs: { appDirectory: true },
    layout: 'padded',
    controls: { matchers: { color: /(background|color)$/i } },
  },
  decorators: [
    (Story) => (
      <NuqsTestingAdapter>
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <ConfirmProvider>
            <Story />
          </ConfirmProvider>
        </QueryClientProvider>
      </NuqsTestingAdapter>
    ),
  ],
};

export default preview;
