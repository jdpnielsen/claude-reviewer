import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import BrowseSidebar from './BrowseSidebar';
import type { TreeNode } from '@/app/browse/types';

const tree: TreeNode = {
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
    { name: 'package.json', path: 'package.json', type: 'file' },
    { name: 'README.md', path: 'README.md', type: 'file', conversationCount: 1 },
  ],
};

const meta = {
  component: BrowseSidebar,
  args: {
    repoPath: '/Users/dev/projects/shop',
    tree,
    expandedFolders: new Set(['', 'src', 'src/orders']),
    selectedFile: 'src/orders/total.ts',
    onToggleFolder: fn(),
    onSelectFile: fn(),
    onChangeRepo: fn(),
  },
} satisfies Meta<typeof BrowseSidebar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithTree: Story = {};

export const Loading: Story = {
  args: { tree: null, selectedFile: null },
};
