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
      <div className="pr-tabs" style={{ minHeight: 220, alignItems: 'flex-start' }}>
        <Story />
      </div>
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
