import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import { pr } from '../../.storybook/fixtures';
import { statusConfig } from '../../app/prs/[id]/utils';
import { PullRequestStatus } from '../../lib/enum';
import PRHeader from './PRHeader';

const withStatus = (status: PullRequestStatus) => ({
  pr: { ...pr, status },
  config: statusConfig[status],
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
    onRequestAIReview: fn(),
    onClose: fn(),
    onReopen: fn(),
    onSync: fn(),
    onDelete: fn(),
    onSaveDescription: fn(async () => {}),
  },
} satisfies Meta<typeof PRHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Pending: Story = {};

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

export const NoDescription: Story = {
  args: { pr: { ...pr, description: '' } },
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
