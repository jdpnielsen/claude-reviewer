import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import ConversationsHeader from './ConversationsHeader';
import { ConversationStatus } from '@/lib/enum';

const meta = {
  component: ConversationsHeader,
  args: {
    repoPath: '/Users/dev/projects/shop',
    filter: 'all',
    conversationsCount: 7,
    onChangeRepo: fn(),
    onFilterChange: fn(),
  },
} satisfies Meta<typeof ConversationsHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const All: Story = {};

export const ActiveFilter: Story = {
  args: { filter: ConversationStatus.Active },
};

export const NoConversations: Story = {
  args: { conversationsCount: 0 },
};

export const Interactive: Story = {
  render: function Render(args) {
    const [filter, setFilter] = useState<ConversationStatus | 'all'>('all');
    return <ConversationsHeader {...args} filter={filter} onFilterChange={setFilter} />;
  },
};
