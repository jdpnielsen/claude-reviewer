import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import {
  comments,
  commits,
  commitSpecificThread,
  PR_ID,
  pr,
  resolvedThread,
} from '../../../.storybook/fixtures';
import { withThreadActions } from '../../../.storybook/thread-actions';
import ConversationTab from './ConversationTab';

const meta = {
  component: ConversationTab,
  decorators: [withThreadActions],
  args: {
    prId: PR_ID,
    description: pr.description,
    onSaveDescription: fn(async () => {}),
    comments: [...comments, commitSpecificThread],
    commits,
    onJumpToComment: fn(),
  },
} satisfies Meta<typeof ConversationTab>;

export default meta;
type Story = StoryObj<typeof meta>;

export const UnresolvedAndResolved: Story = {};

export const AllResolved: Story = {
  args: { comments: [resolvedThread] },
};

export const Empty: Story = {
  args: { comments: [] },
};
