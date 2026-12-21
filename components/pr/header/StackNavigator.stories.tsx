import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { PR_ID, stack } from '../../../.storybook/fixtures';
import { withGitStatus } from '../../../.storybook/git-status';
import { PullRequestStatus, PushStatus } from '../../../lib/enum';
import type { StackEntry } from '../../../lib/stack';
import StackNavigator from './StackNavigator';

// Each entry's `push` as the push status GET /api/prs/[id]/git-status
// returns for it.
const gitStatuses = (entries: StackEntry[]) =>
  Object.fromEntries(entries.map((e) => [e.uuid, { commit_count: 1, push_status: e.push }]));

const meta = {
  component: StackNavigator,
  decorators: [withGitStatus],
  parameters: { gitStatuses: gitStatuses(stack) },
  args: { stack, currentUuid: PR_ID },
} satisfies Meta<typeof StackNavigator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const RootSelected: Story = {
  args: { currentUuid: stack[0].uuid },
};

const branchingStack: StackEntry[] = [
  ...stack.map((entry) => ({ ...entry, stale: false })),
  {
    uuid: 'sibling-pr',
    title: 'Export totals to CSV',
    status: PullRequestStatus.Pending,
    head_ref: 'feature/totals-csv',
    base_ref: stack[1].head_ref,
    depth: 2,
    stale: false,
    push: {
      status: PushStatus.Diverged,
      remoteBranch: 'origin/feature/totals-csv',
      ahead: 2,
      behind: 1,
    },
  },
  {
    uuid: 'second-child-pr',
    title: 'Validate line items',
    status: PullRequestStatus.Merged,
    head_ref: 'feature/validate-items',
    base_ref: stack[0].head_ref,
    depth: 1,
    stale: false,
    push: {
      status: PushStatus.RemoteDeleted,
      remoteBranch: 'origin/feature/validate-items',
      ahead: 0,
      behind: 0,
    },
  },
];

export const Branching: Story = {
  args: { stack: branchingStack },
  parameters: { gitStatuses: gitStatuses(branchingStack) },
};

// Each open PR's push status is requested separately, with a skeleton of its
// badge until it has loaded.
export const PushStatusLoading: Story = {
  parameters: { gitStatuses: Object.fromEntries(stack.map((e) => [e.uuid, null])) },
};
