import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import { commits, commitSpecificThread, makeComment, PR_ID } from '../../../../.storybook/fixtures';
import { withThreadActions } from '../../../../.storybook/thread-actions';
import UnmatchedCommitComments from './UnmatchedCommitComments';

// An empty `items` list renders nothing, so it has no story.
const meta = {
  component: UnmatchedCommitComments,
  decorators: [withThreadActions],
  args: {
    items: [commitSpecificThread],
    commits,
    prId: PR_ID,
    onJumpToComment: fn(),
  },
} satisfies Meta<typeof UnmatchedCommitComments>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OneComment: Story = {};

export const SeveralComments: Story = {
  args: {
    items: [
      commitSpecificThread,
      {
        comment: makeComment({
          id: 6,
          uuid: 'cs7b8c9d',
          commit_sha: commits[0].sha,
          line_number: 22,
          end_line_number: 22,
          content: 'Name this `subtotal`?',
          anchor_content: '  let total = 0;',
          resolved: true,
        }),
        replies: [],
      },
    ],
  },
};
