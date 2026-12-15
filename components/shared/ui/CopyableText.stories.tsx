import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import CopyableText from './CopyableText';

const meta = {
  component: CopyableText,
  args: {
    text: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
    children: 'a1b2c3d',
    className: 'commit-sha',
    title: 'Copy full SHA',
  },
} satisfies Meta<typeof CopyableText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const CommitSha: Story = {};

export const CommentId: Story = {
  args: {
    text: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    children: '7c9e6679',
    className: 'comment-id',
    title: 'Copy comment ID',
  },
};

export const DefaultTitle: Story = {
  args: { title: undefined, className: undefined },
};
