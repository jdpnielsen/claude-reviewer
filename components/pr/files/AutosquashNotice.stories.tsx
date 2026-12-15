import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { autosquash, commits, squashedCommits } from '../../../.storybook/fixtures';
import AutosquashNotice from './AutosquashNotice';

const meta = {
  component: AutosquashNotice,
  args: {
    view: { error: "git merge-base failed: fatal: Not a valid object name 'main'" },
  },
} satisfies Meta<typeof AutosquashNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const BuildError: Story = {};

export const UnmatchedMarker: Story = {
  args: {
    view: {
      ...autosquash,
      commits: [
        ...squashedCommits,
        {
          ...squashedCommits[1],
          sha: 'f'.repeat(40),
          shortSha: 'fffffff',
          message: 'fixup! Rename LineItem',
          unmatchedMarker: true,
        },
      ],
    },
  },
};

export const Conflict: Story = {
  args: {
    view: {
      ...autosquash,
      commits: squashedCommits.slice(0, 1),
      matchesHead: false,
      conflict: {
        sha: commits[1].sha,
        shortSha: commits[1].shortSha,
        message: commits[1].message,
        targetSha: commits[1].sha,
        files: ['lib/total.ts'],
      },
    },
  },
};

export const DifferentEndResult: Story = {
  args: { view: { ...autosquash, matchesHead: false } },
};
