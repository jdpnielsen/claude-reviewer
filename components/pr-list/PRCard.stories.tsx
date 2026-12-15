import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { pr } from '../../.storybook/fixtures';
import PRCard from './PRCard';
import { PullRequestStatus } from '@/lib/enum';
import type { PullRequest } from '@/lib/queries/prs';
import { groupStacks } from '@/lib/stack-grouping';

const listPR: PullRequest = {
  uuid: pr.uuid,
  repo_path: pr.repo_path,
  title: pr.title,
  description: pr.description,
  base_ref: pr.base_ref,
  head_ref: pr.head_ref,
  status: pr.status,
  created_at: pr.created_at,
  updated_at: pr.updated_at,
  commit_count: 3,
  unresolved_count: 2,
};

const meta = {
  component: PRCard,
  decorators: [
    (Story) => (
      <div className="pr-list">
        <Story />
      </div>
    ),
  ],
  args: { pr: listPR, depth: 0, guides: [], hasChildren: false },
} satisfies Meta<typeof PRCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Pending: Story = {};

export const Approved: Story = {
  args: { pr: { ...listPR, status: PullRequestStatus.Approved, unresolved_count: 0 } },
};

export const ChangesRequested: Story = {
  args: { pr: { ...listPR, status: PullRequestStatus.ChangesRequested } },
};

export const Merged: Story = {
  args: { pr: { ...listPR, status: PullRequestStatus.Merged, unresolved_count: 0 } },
};

export const Closed: Story = {
  args: { pr: { ...listPR, status: PullRequestStatus.Closed, unresolved_count: 0 } },
};

// commit_count is null when the PR's checkout is gone.
export const RepoGone: Story = {
  args: { pr: { ...listPR, commit_count: null } },
};

export const LongTitle: Story = {
  args: {
    pr: {
      ...listPR,
      title:
        'Rework the discount pipeline so stacked percentage and fixed-amount discounts apply in a stable order across every checkout path',
      head_ref: 'feature/rework-discount-pipeline-with-stable-ordering',
    },
  },
};

const stackPRs: PullRequest[] = [
  { ...listPR, uuid: 'a1b2c3d4', title: 'Add order totals', head_ref: 'feature/totals' },
  {
    ...listPR,
    uuid: 'e5f6a7b8',
    title: 'Apply discounts to totals',
    base_ref: 'feature/totals',
    head_ref: 'feature/discounts',
  },
  {
    ...listPR,
    uuid: 'c9d0e1f2',
    title: 'Show totals at checkout',
    base_ref: 'feature/discounts',
    head_ref: 'feature/checkout-totals',
  },
  {
    ...listPR,
    uuid: 'a3b4c5d6',
    title: 'Round totals to cents',
    base_ref: 'feature/totals',
    head_ref: 'feature/rounding',
    status: PullRequestStatus.Approved,
  },
];

// Several PRs stacked on each other, as app/page.tsx lists them.
export const Stack: Story = {
  render: () => (
    <>
      {groupStacks(stackPRs).map((row) => (
        <PRCard key={row.pr.uuid} {...row} />
      ))}
    </>
  ),
};
