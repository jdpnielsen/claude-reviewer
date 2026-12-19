import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import PushStatusBadge from './PushStatusBadge';
import { PushStatus } from '@/lib/enum';

const remoteBranch = 'origin/feature/line-items';

const meta = {
  component: PushStatusBadge,
  args: { push: { status: PushStatus.InSync, remoteBranch, ahead: 0, behind: 0 } },
} satisfies Meta<typeof PushStatusBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const InSync: Story = {};
export const NotPushed: Story = {
  args: { push: { status: PushStatus.NotPushed, remoteBranch: null, ahead: 0, behind: 0 } },
};
export const Ahead: Story = {
  args: { push: { status: PushStatus.Ahead, remoteBranch, ahead: 2, behind: 0 } },
};
export const Behind: Story = {
  args: { push: { status: PushStatus.Behind, remoteBranch, ahead: 0, behind: 1 } },
};
export const Diverged: Story = {
  args: { push: { status: PushStatus.Diverged, remoteBranch, ahead: 3, behind: 2 } },
};
export const RemoteDeleted: Story = {
  args: { push: { status: PushStatus.RemoteDeleted, remoteBranch, ahead: 0, behind: 0 } },
};
export const Unknown: Story = {
  args: { push: { status: PushStatus.Unknown, remoteBranch: null, ahead: 0, behind: 0 } },
};
