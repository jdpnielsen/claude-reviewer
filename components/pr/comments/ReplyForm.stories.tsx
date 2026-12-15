import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { commitMessageThread, lineThread, makeComment } from '../../../.storybook/fixtures';
import { withThreadActions } from '../../../.storybook/thread-actions';
import ReplyForm from './ReplyForm';
import { LineType } from '@/lib/enum';

const meta = {
  component: ReplyForm,
  decorators: [withThreadActions],
  args: { comment: lineThread.comment },
} satisfies Meta<typeof ReplyForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OnAddedLine: Story = {};

export const OnCommitMessage: Story = {
  args: { comment: commitMessageThread.comment },
};

// A removed line has no new-side content, so there is no "Insert suggestion".
export const OnRemovedLine: Story = {
  args: {
    comment: makeComment({
      line_type: LineType.Old,
      line_number: 23,
      end_line_number: 23,
      content: 'Why was this line removed?',
    }),
  },
};
