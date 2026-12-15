import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import { PullRequestStatus } from '../../lib/enum';
import ReviewPanel from './ReviewPanel';

const meta = {
  component: ReviewPanel,
  args: {
    status: PullRequestStatus.Pending,
    reviewSummary: '',
    setReviewSummary: fn(),
    submitting: false,
    submitReview: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ display: 'flex', justifyContent: 'flex-end', minHeight: 360 }}>
        <Story />
      </div>
    ),
  ],
  // Keeps reviewSummary in state so the textarea can be typed in.
  render: function Render(args) {
    const [reviewSummary, setReviewSummary] = useState(args.reviewSummary);
    return (
      <ReviewPanel {...args} reviewSummary={reviewSummary} setReviewSummary={setReviewSummary} />
    );
  },
} satisfies Meta<typeof ReviewPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Pending: Story = {};

export const Approved: Story = {
  args: { status: PullRequestStatus.Approved },
};

export const Open: Story = {
  args: { reviewSummary: 'Looks good once the rounding comment is addressed.' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Submit Review/ }));
  },
};

export const Submitting: Story = {
  args: { submitting: true, reviewSummary: 'Approving.' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Submit Review/ }));
  },
};
