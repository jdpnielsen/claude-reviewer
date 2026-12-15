import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import {
  commitMessageThread,
  commitSpecificThread,
  lineThread,
  PR_ID,
} from '../../../.storybook/fixtures';
import CommentLink from './CommentLink';

const meta = {
  component: CommentLink,
  args: {
    prId: PR_ID,
    comment: lineThread.comment,
    onJumpToComment: fn(),
    children: 'View in Files',
  },
} satisfies Meta<typeof CommentLink>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ViewInFiles: Story = {};

export const ViewInCommit: Story = {
  args: { comment: commitSpecificThread.comment, children: 'View in commit' },
};

export const ViewCommit: Story = {
  args: { comment: commitMessageThread.comment, children: 'View commit' },
};
