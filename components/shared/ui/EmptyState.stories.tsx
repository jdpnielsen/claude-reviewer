import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { GitPullRequest, MessageSquare } from 'lucide-react';

import EmptyState from './EmptyState';

const meta = {
  component: EmptyState,
  args: { icon: MessageSquare, children: <p>No comments on this PR yet.</p> },
} satisfies Meta<typeof EmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithTitle: Story = {
  args: {
    icon: GitPullRequest,
    title: 'No pull requests yet',
    children: (
      <>
        <p>Create a PR using the CLI:</p>
        <code>claude-reviewer create --title &quot;Your PR title&quot;</code>
      </>
    ),
  },
};
