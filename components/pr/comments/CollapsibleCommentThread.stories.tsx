import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { lineThread, resolvedThread, suggestionThread } from '../../../.storybook/fixtures';
import { withThreadActions } from '../../../.storybook/thread-actions';
import CollapsibleCommentThread from './CollapsibleCommentThread';
import { TargetedCommentContext } from './TargetedCommentContext';

const meta = {
  component: CollapsibleCommentThread,
  decorators: [withThreadActions],
  args: { item: lineThread },
} satisfies Meta<typeof CollapsibleCommentThread>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Unresolved: Story = {};

export const WithSuggestion: Story = {
  args: { item: suggestionThread },
};

// A resolved thread starts collapsed to its first line.
export const Resolved: Story = {
  args: { item: resolvedThread },
};

// A "View in Files" link to a resolved thread expands and highlights it.
export const Targeted: Story = {
  args: { item: resolvedThread },
  decorators: [
    (Story) => (
      <TargetedCommentContext value={resolvedThread.comment.uuid}>
        <Story />
      </TargetedCommentContext>
    ),
  ],
};
