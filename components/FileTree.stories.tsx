import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import FileTree from './FileTree';
import { fileTreeFromPaths } from '@/lib/file-tree';

const files = [
  { path: 'lib/total.ts' },
  { path: 'lib/discount.ts' },
  { path: 'lib/legacy/rounding.ts' },
  { path: 'tests/total.test.ts' },
  { path: 'package.json' },
];

const meta = {
  component: FileTree<{ path: string }>,
  args: {
    entries: fileTreeFromPaths(files),
    isFolderOpen: (_path: string): boolean => true,
    onToggleFolder: fn(),
    isFileActive: (path) => path === 'lib/total.ts',
    onSelectFile: fn(),
  },
  decorators: [
    (Story) => (
      <div className="file-list" style={{ width: 280 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof FileTree<{ path: string }>>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const FolderClosed: Story = {
  args: { isFolderOpen: (path) => path !== 'lib/legacy' },
};

export const WithFileMeta: Story = {
  args: { renderFileMeta: (file) => <span className="file-stats">{file.path.length}</span> },
};

// Keeps the open folders and the selected file in state.
export const Interactive: Story = {
  render: function Render(args) {
    const [closed, setClosed] = useState<Set<string>>(new Set());
    const [selected, setSelected] = useState<string | null>(null);
    return (
      <FileTree
        {...args}
        isFolderOpen={(path) => !closed.has(path)}
        onToggleFolder={(path) =>
          setClosed((prev) => {
            const next = new Set(prev);
            if (next.has(path)) next.delete(path);
            else next.add(path);
            return next;
          })
        }
        isFileActive={(path) => path === selected}
        onSelectFile={(entry) => setSelected(entry.path)}
      />
    );
  },
};
