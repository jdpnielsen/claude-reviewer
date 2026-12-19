import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import { pr, pushStatus } from '../../../.storybook/fixtures';
import { PullRequestStatus } from '../../../lib/enum';
import PRHeader from './PRHeader';

const withStatus = (status: PullRequestStatus) => ({
  pr: { ...pr, status },
});

const meta = {
  component: PRHeader,
  args: {
    ...withStatus(PullRequestStatus.Pending),
    requestingAI: false,
    statusChanging: false,
    syncing: false,
    deleting: false,
    repoAvailable: true,
    pushStatus,
    onRequestAIReview: fn(),
    onClose: fn(),
    onReopen: fn(),
    onSync: fn(),
    onDelete: fn(),
  },
} satisfies Meta<typeof PRHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Pending: Story = {};

// A title too long for its line ends in an ellipsis, so the header has the
// same height on every PR. Hover it for the whole title, or click it to
// show it in full.
export const LongTitle: Story = {
  args: {
    pr: {
      ...pr,
      title:
        'List orders on /orders, with paging, sorting by date and total, and a filter for the order status',
    },
  },
};

export const Approved: Story = {
  args: withStatus(PullRequestStatus.Approved),
};

export const ChangesRequested: Story = {
  args: withStatus(PullRequestStatus.ChangesRequested),
};

export const Merged: Story = {
  args: withStatus(PullRequestStatus.Merged),
};

export const Closed: Story = {
  args: withStatus(PullRequestStatus.Closed),
};

export const Busy: Story = {
  args: { syncing: true, requestingAI: true, deleting: true },
};

export const RepoGone: Story = {
  args: { repoAvailable: false },
};

export const CloseMenuOpen: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Close/ }));
  },
};
