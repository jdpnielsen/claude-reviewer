import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { PR_ID, pr } from '../../../.storybook/fixtures';
import RepoGoneNotice from './RepoGoneNotice';

const meta = {
  component: RepoGoneNotice,
  args: { repoPath: pr.repo_path, prUuid: PR_ID },
} satisfies Meta<typeof RepoGoneNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const RemovedWorktree: Story = {
  args: { repoPath: '/Users/dev/projects/shop/.claude/worktrees/order-totals' },
};
