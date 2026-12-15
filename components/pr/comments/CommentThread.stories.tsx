import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import {
  commitMessageThread,
  lineThread,
  makeReply,
  resolvedThread,
  suggestionThread,
} from '../../../.storybook/fixtures';
import { StoryThreadActions, withThreadActions } from '../../../.storybook/thread-actions';
import CommentThread from './CommentThread';

const meta = {
  component: CommentThread,
  decorators: [withThreadActions],
  args: { item: lineThread },
} satisfies Meta<typeof CommentThread>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithReply: Story = {};

export const Suggestion: Story = {
  args: { item: suggestionThread },
};

export const Resolved: Story = {
  args: { item: resolvedThread },
};

export const OnCommitMessage: Story = {
  args: { item: commitMessageThread },
};

export const MirroredFromGitHub: Story = {
  args: {
    item: {
      ...lineThread,
      replies: [
        makeReply({
          author: 'github:octocat',
          author_kind: 'human',
          source_url: 'https://github.com/example/shop/pull/1#discussion_r1',
          content: 'Agreed with the integer cents idea.',
        }),
      ],
    },
  },
};

export const Replying: Story = {
  decorators: [
    (Story) => (
      <StoryThreadActions initial={{ replyingTo: lineThread.comment.uuid }}>
        <Story />
      </StoryThreadActions>
    ),
  ],
};

export const Editing: Story = {
  decorators: [
    (Story) => (
      <StoryThreadActions
        initial={{
          editingComment: { uuid: lineThread.comment.uuid, content: lineThread.comment.content },
        }}
      >
        <Story />
      </StoryThreadActions>
    ),
  ],
};
