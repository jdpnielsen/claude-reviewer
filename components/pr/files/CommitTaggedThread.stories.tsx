import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import {
  commits,
  commitSpecificThread,
  makeComment,
  makeReply,
  PR_ID,
} from '../../../.storybook/fixtures';
import { withThreadActions } from '../../../.storybook/thread-actions';
import CommitTaggedThread from './CommitTaggedThread';

const meta = {
  component: CommitTaggedThread,
  decorators: [withThreadActions],
  args: {
    item: commitSpecificThread,
    commits,
    prId: PR_ID,
    onJumpToComment: fn(),
    placement: 'matched',
  },
} satisfies Meta<typeof CommitTaggedThread>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Matched: Story = {};

export const Unmatched: Story = {
  args: { placement: 'unmatched' },
};

export const WithReply: Story = {
  args: {
    item: {
      ...commitSpecificThread,
      replies: [makeReply({ content: 'It runs once now; the second call was in a test helper.' })],
    },
  },
};

export const CommitNoLongerInPR: Story = {
  args: {
    item: {
      comment: makeComment({
        ...commitSpecificThread.comment,
        commit_sha: '0123456789abcdef0123456789abcdef01234567',
      }),
      replies: [],
    },
    placement: 'unmatched',
  },
};
