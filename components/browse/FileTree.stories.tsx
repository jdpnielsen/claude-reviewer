import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import FileTree from './FileTree';
import type { TreeNode } from '@/app/browse/types';

const sampleTree: TreeNode = {
  name: 'shop',
  path: '',
  type: 'directory',
  children: [
    {
      name: 'src',
      path: 'src',
      type: 'directory',
      children: [
        {
          name: 'orders',
          path: 'src/orders',
          type: 'directory',
          children: [
            { name: 'total.ts', path: 'src/orders/total.ts', type: 'file', conversationCount: 2 },
            { name: 'discount.ts', path: 'src/orders/discount.ts', type: 'file' },
          ],
        },
        { name: 'index.ts', path: 'src/index.ts', type: 'file' },
      ],
    },
    {
      name: 'tests',
      path: 'tests',
      type: 'directory',
      children: [{ name: 'total.test.ts', path: 'tests/total.test.ts', type: 'file' }],
    },
    { name: 'package.json', path: 'package.json', type: 'file' },
    { name: 'README.md', path: 'README.md', type: 'file', conversationCount: 1 },
  ],
};

const meta = {
  component: FileTree,
  args: {
    node: sampleTree,
    expandedFolders: new Set(['', 'src', 'src/orders']),
    selectedFile: null,
    onToggleFolder: fn(),
    onSelectFile: fn(),
  },
  decorators: [
    (Story) => (
      <div className="browse-sidebar">
        <div className="file-list">
          <Story />
        </div>
      </div>
    ),
  ],
} satisfies Meta<typeof FileTree>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Expanded: Story = {};

export const Collapsed: Story = {
  args: { expandedFolders: new Set(['']) },
};

export const WithSelectedFile: Story = {
  args: { selectedFile: 'src/orders/total.ts' },
};

export const Interactive: Story = {
  render: function Render(args) {
    const [expanded, setExpanded] = useState<Set<string>>(new Set(['']));
    const [selected, setSelected] = useState<string | null>(null);
    return (
      <FileTree
        {...args}
        expandedFolders={expanded}
        selectedFile={selected}
        onToggleFolder={(path) =>
          setExpanded((prev) => {
            const next = new Set(prev);
            if (next.has(path)) next.delete(path);
            else next.add(path);
            return next;
          })
        }
        onSelectFile={setSelected}
      />
    );
  },
};
