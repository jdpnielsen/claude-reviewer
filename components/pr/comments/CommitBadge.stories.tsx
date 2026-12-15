import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import { commits, commitSpecificThread, PR_ID } from '../../../.storybook/fixtures';
import CommentLink from './CommentLink';
import CommitBadge from './CommitBadge';

const meta = {
  component: CommitBadge,
  args: { commitSha: commits[1].sha, commits },
} satisfies Meta<typeof CommitBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Commit: Story = {};

export const CumulativeDiff: Story = {
  args: { commitSha: null },
};

export const UnknownCommit: Story = {
  args: { commitSha: '0123456789abcdef0123456789abcdef01234567' },
};

export const BlockWithLink: Story = {
  args: {
    block: true,
    children: (
      <CommentLink prId={PR_ID} comment={commitSpecificThread.comment} onJumpToComment={fn()}>
        View in commit
      </CommentLink>
    ),
  },
};
