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
