import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import {
  commitMessageThread,
  commits,
  commitSpecificThread,
  lineThread,
  makeComment,
  PR_ID,
  resolvedThread,
  suggestionThread,
} from '../../../.storybook/fixtures';
import { withThreadActions } from '../../../.storybook/thread-actions';
import ThreadRow from './ThreadRow';
import { CommentTargetType, ReviewAction } from '@/lib/enum';

function reviewSummary(action: ReviewAction, content: string) {
  return {
    comment: makeComment({
      uuid: `rs-${action}`,
      target_type: CommentTargetType.ReviewSummary,
      review_action: action,
      file_path: '',
      line_number: 0,
      end_line_number: 0,
      anchor_content: null,
      content,
    }),
    replies: [],
  };
}

const meta = {
  component: ThreadRow,
  decorators: [withThreadActions],
  args: {
    prId: PR_ID,
    item: lineThread,
    commits,
    isExpanded: true,
    onToggle: fn(),
    onJumpToComment: fn(),
  },
  render: function Render(args) {
    const [isExpanded, setIsExpanded] = useState(args.isExpanded);
    return (
      <ThreadRow
        {...args}
        isExpanded={isExpanded}
        onToggle={() => {
          args.onToggle();
          setIsExpanded((e) => !e);
        }}
      />
    );
  },
} satisfies Meta<typeof ThreadRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const LineComment: Story = {};

export const Collapsed: Story = {
  args: { isExpanded: false },
};

export const Discuss: Story = {
  args: { item: suggestionThread },
};

export const Resolved: Story = {
  args: { item: resolvedThread, isExpanded: false },
};

export const OnCommit: Story = {
  args: { item: commitSpecificThread },
};

export const CommitMessage: Story = {
  args: { item: commitMessageThread },
};

export const ChangesRequested: Story = {
  args: {
    item: reviewSummary(ReviewAction.RequestChanges, 'Please keep amounts in integer cents.'),
  },
};

export const Approved: Story = {
  args: { item: reviewSummary(ReviewAction.Approve, 'Looks good, thanks!') },
};

export const PlainComment: Story = {
  args: { item: reviewSummary(ReviewAction.Comment, 'I will take another look tomorrow.') },
};
