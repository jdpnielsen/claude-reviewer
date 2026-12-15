import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import PRStatusBadge from './PRStatusBadge';
import { PullRequestStatus } from '@/lib/enum';

const meta = {
  component: PRStatusBadge,
  args: { status: PullRequestStatus.Pending },
} satisfies Meta<typeof PRStatusBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Pending: Story = {};
export const Approved: Story = { args: { status: PullRequestStatus.Approved } };
export const ChangesRequested: Story = { args: { status: PullRequestStatus.ChangesRequested } };
export const Merged: Story = { args: { status: PullRequestStatus.Merged } };
export const Closed: Story = { args: { status: PullRequestStatus.Closed } };
export const Small: Story = { args: { size: 'small' } };
