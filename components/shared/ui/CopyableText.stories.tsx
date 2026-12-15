import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import CopyableText from './CopyableText';

const meta = {
  component: CopyableText,
  args: {
    text: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
    children: 'a1b2c3d',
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
    title: 'Copy comment ID',
  },
};

export const DefaultTitle: Story = {
  args: { title: undefined },
};

// The icon shows in the gap after the text, which takes no width of its own:
// hover the branch name to see it in the gap before the arrow.
export const IconInGap: Story = {
  args: { text: 'main', children: 'main', title: 'Copy branch name', iconSpace: 'gap' },
  decorators: [
    (Story) => (
      <span style={{ display: 'inline-flex', gap: '1.5rem' }}>
        <Story />
        <span>←</span>
      </span>
    ),
  ],
};

// The text only takes the icon's width while the icon shows.
export const IconOnHover: Story = {
  args: { text: 'feature', children: 'feature', title: 'Copy branch name', iconSpace: 'hover' },
};
