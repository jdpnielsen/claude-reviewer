import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { PR_ID, files, stack } from '../../../.storybook/fixtures';
import PRTabs from './PRTabs';

const meta = {
  component: PRTabs,
  args: {
    activeTab: 'files',
    filesHref: `/prs/${PR_ID}`,
    conversationHref: `/prs/${PR_ID}/conversation`,
    filesCount: files.length,
    unresolvedCount: 2,
  },
} satisfies Meta<typeof PRTabs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Files: Story = {};

export const Conversation: Story = {
  args: { activeTab: 'conversation' },
};

export const NoUnresolved: Story = {
  args: { unresolvedCount: 0 },
};

export const Stacked: Story = {
  args: {
    activeTab: 'stack',
    stackTab: { href: `/prs/${PR_ID}/stack`, size: stack.length, stale: false },
  },
};

export const StackNeedsRestack: Story = {
  args: {
    stackTab: { href: `/prs/${PR_ID}/stack`, size: stack.length, stale: true },
  },
};
