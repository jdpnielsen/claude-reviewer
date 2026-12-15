import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import { draftArgs, useStoryDraft } from '../../../.storybook/draft';
import { commitMessageThread, commits, squashedCommits } from '../../../.storybook/fixtures';
import { withThreadActions } from '../../../.storybook/thread-actions';
import CommitMessagePanel from './CommitMessagePanel';

const meta = {
  component: CommitMessagePanel,
  decorators: [withThreadActions],
  args: {
    commit: commits[0],
    comments: [],
    isMessageReviewed: false,
    toggleMessageReviewed: fn(),
    draft: draftArgs,
    addComment: fn(),
  },
  render: function Render(args) {
    const draft = useStoryDraft(args.draft);
    const [isReviewed, setIsReviewed] = useState(args.isMessageReviewed);
    return (
      <CommitMessagePanel
        {...args}
        draft={draft}
        addComment={() => {
          args.addComment();
          draft.reset();
        }}
        isMessageReviewed={isReviewed}
        toggleMessageReviewed={() => {
          args.toggleMessageReviewed();
          setIsReviewed((r) => !r);
        }}
      />
    );
  },
} satisfies Meta<typeof CommitMessagePanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const SubjectOnly: Story = {
  args: { commit: commits[1] },
};

export const Reviewed: Story = {
  args: { isMessageReviewed: true },
};

export const ReviewedViaPreview: Story = {
  args: { isMessageReviewed: true, messageReviewedVia: 'preview' },
};

export const WithComments: Story = {
  args: {
    comments: [
      commitMessageThread,
      {
        comment: {
          ...commitMessageThread.comment,
          uuid: 'cm9e8d7c',
          content: 'Use the imperative mood in the subject.',
          resolved: true,
        },
        replies: [],
      },
    ],
  },
};

export const Commenting: Story = {
  args: {
    draft: {
      ...draftArgs,
      commentingOnCommitMessage: true,
      newComment: 'Say why it rounds to cents.',
    },
  },
};

export const AutosquashPreview: Story = {
  args: {
    commit: squashedCommits[0],
    absorbed: squashedCommits[0].absorbed,
    messageNeedsEdit: true,
  },
};
