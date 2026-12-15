import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { squashedCommits } from '../../../.storybook/fixtures';
import AbsorbedCommits from './AbsorbedCommits';

// An empty `absorbed` list renders nothing, so it has no story.
const meta = {
  component: AbsorbedCommits,
  args: { absorbed: squashedCommits[0].absorbed, messageNeedsEdit: false },
} satisfies Meta<typeof AbsorbedCommits>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Fixup: Story = {};

export const SquashNeedsEdit: Story = {
  args: {
    absorbed: [
      ...squashedCommits[0].absorbed,
      {
        sha: 'f'.repeat(40),
        shortSha: 'fffffff',
        message: 'squash! Add orderTotal()',
        kind: 'squash',
      },
      {
        sha: '9'.repeat(40),
        shortSha: '9999999',
        message: 'amend! Add orderTotal()',
        kind: 'amend',
      },
    ],
    messageNeedsEdit: true,
  },
};
