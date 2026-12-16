import { Box } from '@mantine/core';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import { commits, squashedCommits } from '../../../.storybook/fixtures';
import CommitSelector from './CommitSelector';

const meta = {
  component: CommitSelector,
  args: {
    commits,
    selectedCommit: null,
    selectCommit: fn(),
    reviewedCommits: [commits[0].sha],
    partiallyReviewedCommits: [commits[1].sha],
  },
  decorators: [
    (Story) => (
      <Box mih={220}>
        <Story />
      </Box>
    ),
  ],
  // Keeps selectedCommit in state so the prev/next buttons and the menu work.
  render: function Render(args) {
    const [selectedCommit, setSelectedCommit] = useState(args.selectedCommit);
    return (
      <CommitSelector
        {...args}
        selectedCommit={selectedCommit}
        selectCommit={(sha) => {
          args.selectCommit(sha);
          setSelectedCommit(sha);
        }}
      />
    );
  },
} satisfies Meta<typeof CommitSelector>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllCommits: Story = {};

export const OneCommitSelected: Story = {
  args: { selectedCommit: commits[1].sha },
};

export const SingleCommitPR: Story = {
  args: { commits: commits.slice(0, 1), reviewedCommits: [], partiallyReviewedCommits: [] },
};

// At the first and last commit of a stacked PR, the buttons link to the
// previous and next PR in the stack.
export const FirstCommitInStack: Story = {
  args: {
    selectedCommit: commits[0].sha,
    previousPR: { title: 'Add LineItem model', href: '/prs/root-pr?commit=abc1234' },
    nextPR: { title: 'Show totals in the cart', href: '/prs/child-pr?commit=def5678' },
  },
};

// In the "All commits" view of a stacked PR, both buttons link to the
// adjacent PRs.
export const AllCommitsInStack: Story = {
  args: {
    selectedCommit: null,
    previousPR: { title: 'Add LineItem model', href: '/prs/root-pr' },
    nextPR: { title: 'Show totals in the cart', href: '/prs/child-pr' },
  },
};

export const LastCommitInStack: Story = {
  args: {
    ...FirstCommitInStack.args,
    selectedCommit: commits[commits.length - 1].sha,
  },
};

export const MenuOpen: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /All commits/ }));
  },
};

export const AutosquashPreview: Story = {
  args: { commits: squashedCommits, reviewedCommits: [], partiallyReviewedCommits: [] },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /All commits/ }));
  },
};
