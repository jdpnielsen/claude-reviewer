import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { pr, pushStatus } from '../../../.storybook/fixtures';
import { withGitStatus } from '../../../.storybook/git-status';
import PRPushStatus from './PRPushStatus';

const meta = {
  component: PRPushStatus,
  decorators: [
    withGitStatus,
    // A container, so the NoPushStatus story renders an element.
    (Story) => (
      <span>
        <Story />
      </span>
    ),
  ],
  args: { uuid: pr.uuid },
} satisfies Meta<typeof PRPushStatus>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  parameters: { gitStatuses: { [pr.uuid]: { commit_count: 3, push_status: pushStatus } } },
};

// A skeleton of the badge until the push status has loaded.
export const Loading: Story = {
  parameters: { gitStatuses: { [pr.uuid]: null } },
};

// A closed or merged PR has no push status, so nothing is rendered.
export const NoPushStatus: Story = {
  parameters: { gitStatuses: { [pr.uuid]: { commit_count: 3, push_status: null } } },
};
