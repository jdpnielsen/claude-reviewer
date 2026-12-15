import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { PR_ID, stack } from '../../../.storybook/fixtures';
import { PullRequestStatus } from '../../../lib/enum';
import StackNavigator from './StackNavigator';

const meta = {
  component: StackNavigator,
  args: { stack, currentUuid: PR_ID },
} satisfies Meta<typeof StackNavigator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const RootSelected: Story = {
  args: { currentUuid: stack[0].uuid },
};

export const Branching: Story = {
  args: {
    stack: [
      ...stack.map((entry) => ({ ...entry, stale: false })),
      {
        uuid: 'sibling-pr',
        title: 'Export totals to CSV',
        status: PullRequestStatus.Pending,
        head_ref: 'feature/totals-csv',
        base_ref: stack[1].head_ref,
        depth: 2,
        stale: false,
      },
      {
        uuid: 'second-child-pr',
        title: 'Validate line items',
        status: PullRequestStatus.Merged,
        head_ref: 'feature/validate-items',
        base_ref: stack[0].head_ref,
        depth: 1,
        stale: false,
      },
    ],
  },
};
