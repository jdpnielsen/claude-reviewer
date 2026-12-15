import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import { files } from '../../.storybook/fixtures';
import FileTree from './FileTree';

const meta = {
  component: FileTree,
  args: {
    files,
    expandedFiles: new Set(['lib/total.ts']),
    collapsedFolders: new Set<string>(),
    setCollapsedFolders: fn(),
    toggleFile: fn(),
    scrollToDiff: fn(),
  },
  decorators: [
    (Story) => (
      <div className="file-list" style={{ width: 280 }}>
        <Story />
      </div>
    ),
  ],
  // Keeps collapsedFolders in state so clicking a folder collapses it.
  render: function Render(args) {
    const [collapsedFolders, setCollapsedFolders] = useState(args.collapsedFolders);
    return (
      <FileTree
        {...args}
        collapsedFolders={collapsedFolders}
        setCollapsedFolders={setCollapsedFolders}
      />
    );
  },
} satisfies Meta<typeof FileTree>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const FolderCollapsed: Story = {
  args: { collapsedFolders: new Set(['lib/legacy']) },
};

export const NothingExpanded: Story = {
  args: { expandedFiles: new Set<string>() },
};
