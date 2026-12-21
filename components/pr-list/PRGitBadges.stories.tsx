import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useQueryClient } from '@tanstack/react-query';

import { pr, pushStatus } from '../../.storybook/fixtures';
import PRGitBadges from './PRGitBadges';
import type { PRGitStatus } from '@/lib/pr-git-status';
import { prGitStatusQueryKey } from '@/lib/queries/prs';

const meta = {
  component: PRGitBadges,
  decorators: [
    (Story) => (
      <div className="pr-list" style={{ display: 'flex', gap: 16, fontSize: 14 }}>
        <Story />
      </div>
    ),
    // parameters.gitStatus is the query's data; without it the query is
    // still loading.
    function GitStatus(Story, { parameters }) {
      const queryClient = useQueryClient();
      if (parameters.gitStatus) {
        queryClient.setQueryData(prGitStatusQueryKey(pr.uuid), parameters.gitStatus);
      }
      return <Story />;
    },
  ],
  // Not enabled, so a story without data stays loading.
  args: { uuid: pr.uuid, open: true, enabled: false },
} satisfies Meta<typeof PRGitBadges>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  parameters: { gitStatus: { commit_count: 3, push_status: pushStatus } satisfies PRGitStatus },
};

export const OneCommitClosedPR: Story = {
  args: { open: false },
  parameters: { gitStatus: { commit_count: 1, push_status: null } satisfies PRGitStatus },
};

// A skeleton of each badge until the query has data.
export const Loading: Story = {};

// A closed PR has no push status, so only the commit count's skeleton.
export const LoadingClosedPR: Story = { args: { open: false } };
