import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import { commits } from '../../../.storybook/fixtures';
import FilesToolbar from './FilesToolbar';

const meta = {
  component: FilesToolbar,
  args: {
    commits,
    selectedCommit: null,
    selectCommit: fn(),
    reviewedCommits: [],
    partiallyReviewedCommits: [commits[0].sha],
    onExpandAll: fn(),
    onCollapseAll: fn(),
    canExpand: true,
    hideWhitespace: { on: false, onToggle: fn() },
    autosquash: null,
    commitReviewed: null,
  },
  // FilesToolbar renders a fragment of controls that PRTabs' row lays out.
  decorators: [
    (Story) => (
      // The tab bar's left group, as the PR page lays it out.
      <div className="pr-tabbar-left">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof FilesToolbar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllCommits: Story = {};

export const WhitespaceHidden: Story = {
  args: { hideWhitespace: { on: true, onToggle: fn() } },
};

export const WithAutosquashSwitch: Story = {
  args: {
    autosquash: {
      on: false,
      title: 'Preview the branch with its fixup!/amend!/squash! commits folded in',
      onToggle: fn(),
    },
  },
};

export const AutosquashOn: Story = {
  args: {
    autosquash: {
      on: true,
      title: "1 of the PR's 3 commits folds into an earlier one",
      onToggle: fn(),
    },
  },
};

export const CommitSelected: Story = {
  args: {
    selectedCommit: commits[1].sha,
    canExpand: false,
    commitReviewed: { reviewed: false, onToggle: fn() },
  },
};

export const CommitReviewed: Story = {
  args: {
    selectedCommit: commits[0].sha,
    reviewedCommits: [commits[0].sha],
    partiallyReviewedCommits: [],
    commitReviewed: { reviewed: true, onToggle: fn() },
  },
};
