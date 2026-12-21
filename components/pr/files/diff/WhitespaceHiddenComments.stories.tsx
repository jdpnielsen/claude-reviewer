import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { lineThread, resolvedThread } from '../../../../.storybook/fixtures';
import { withThreadActions } from '../../../../.storybook/thread-actions';
import WhitespaceHiddenComments from './WhitespaceHiddenComments';

// An empty `items` list renders nothing, so it has no story.
const meta = {
  component: WhitespaceHiddenComments,
  decorators: [withThreadActions],
  args: { items: [lineThread] },
} satisfies Meta<typeof WhitespaceHiddenComments>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OneComment: Story = {};

export const SeveralComments: Story = {
  args: { items: [lineThread, resolvedThread] },
};
