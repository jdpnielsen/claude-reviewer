import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { lineThread, suggestionThread } from '../../../.storybook/fixtures';
import CommentBody from './CommentBody';

const meta = {
  component: CommentBody,
  args: {
    content: lineThread.comment.content,
    filePath: 'lib/total.ts',
    className: 'comment-content',
  },
} satisfies Meta<typeof CommentBody>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Prose: Story = {};

export const WithSuggestion: Story = {
  args: { content: suggestionThread.comment.content },
};

export const MarkdownAndCode: Story = {
  args: {
    content: [
      'Two things:',
      '',
      '1. `qty` can be a float here.',
      '2. The loop could be a `reduce`:',
      '',
      '```ts',
      'const sum = items.reduce((acc, item) => acc + item.price * item.qty, 0);',
      '```',
    ].join('\n'),
  },
};

export const GitHubRefs: Story = {
  args: {
    content:
      'Same fix as https://github.com/example/shop/pull/7 and commit 1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b.',
  },
};

export const ReplyContent: Story = {
  args: {
    content: 'Done in the next commit.',
    className: 'reply-content',
  },
};
