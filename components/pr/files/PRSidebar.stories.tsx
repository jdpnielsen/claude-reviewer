import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import { files } from '../../../.storybook/fixtures';
import PRSidebar from './PRSidebar';

const meta = {
  component: PRSidebar,
  args: {
    files,
    expandedFiles: new Set(files.map((f) => f.path)),
    collapsedFolders: new Set<string>(),
    setCollapsedFolders: fn(),
    toggleFile: fn(),
    scrollToDiff: fn(),
  },
  render: function Render(args) {
    const [collapsedFolders, setCollapsedFolders] = useState(args.collapsedFolders);
    return (
      <PRSidebar
        {...args}
        collapsedFolders={collapsedFolders}
        setCollapsedFolders={setCollapsedFolders}
      />
    );
  },
} satisfies Meta<typeof PRSidebar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const OneFile: Story = {
  args: { files: files.slice(0, 1), expandedFiles: new Set<string>() },
};

const deepFiles = [
  'apps/frontend/app/components/ApiKeys/ApiKeys.tsx',
  'apps/frontend/app/components/ApiKeys/index.ts',
  'apps/frontend/app/screens/BillingScreen/screens/SubscriptionScreen/components/SignupConfirmationModal/SignupConfirmationModal.tsx',
  'apps/backend/src/routes/keys.ts',
  'README.md',
].map((path) => ({ ...files[0], path }));

// Switch to "Compact folders" or "By path" to list the same files without
// the chains of folders.
export const DeepFolders: Story = {
  args: { files: deepFiles, expandedFiles: new Set<string>() },
};
