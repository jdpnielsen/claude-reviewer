import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { lineThread, makeReply } from '../../../.storybook/fixtures';
import { StoryThreadActions, withThreadActions } from '../../../.storybook/thread-actions';
import CommentReply from './CommentReply';
import { AuthorKind } from '@/lib/enum';

const reply = makeReply();

const meta = {
  component: CommentReply,
  decorators: [withThreadActions],
  args: { comment: lineThread.comment, reply },
} satisfies Meta<typeof CommentReply>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FromAgent: Story = {};

export const FromHuman: Story = {
  args: {
    reply: makeReply({
      author: 'You',
      author_kind: AuthorKind.Human,
      content: 'Thanks, that works.',
    }),
  },
};

export const MirroredFromGitHub: Story = {
  args: {
    reply: makeReply({
      author: 'github:octocat',
      author_kind: AuthorKind.Human,
      source_url: 'https://github.com/example/shop/pull/1#discussion_r1',
      content: 'Agreed with the integer cents idea.',
    }),
  },
};

export const Edited: Story = {
  args: { reply: makeReply({ edited_at: '2026-12-11 10:20:00' }) },
};

export const WithSuggestion: Story = {
  args: {
    reply: makeReply({
      content:
        'How about this instead?\n\n```suggestion\n  return Math.round(sum);\n```\n\nwith `sum` in cents.',
    }),
  },
};

// An optimistic reply, before the server returns its uuid, has no buttons.
export const Pending: Story = {
  args: { reply: makeReply({ uuid: 'temp-1', author: 'You', author_kind: AuthorKind.Human }) },
};

export const Editing: Story = {
  decorators: [
    (Story) => (
      <StoryThreadActions
        initial={{
          editingComment: {
            uuid: reply.uuid,
            content: reply.content,
            replyOf: lineThread.comment.uuid,
          },
        }}
      >
        <Story />
      </StoryThreadActions>
    ),
  ],
};
