import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import RepoPathPicker from './RepoPathPicker';

const meta = {
  component: RepoPathPicker,
  args: {
    heading: 'Browse Repository',
    description: 'Enter the path to a git repository to browse files and add comments.',
    submitLabel: 'Browse',
    inputPath: '',
    onInputPathChange: fn(),
    onSubmit: fn(),
    recentRepos: ['/Users/dev/projects/shop', '/Users/dev/projects/claude-reviewer'],
  },
} satisfies Meta<typeof RepoPathPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithRecentRepos: Story = {};

export const NoRecentRepos: Story = {
  args: { recentRepos: [] },
};

export const Conversations: Story = {
  args: {
    heading: 'Conversations',
    description: 'Enter the path to a git repository to view its conversations.',
    submitLabel: 'View Conversations',
  },
};

export const Interactive: Story = {
  render: function Render(args) {
    const [inputPath, setInputPath] = useState('/Users/dev/projects/');
    return <RepoPathPicker {...args} inputPath={inputPath} onInputPathChange={setInputPath} />;
  },
};
