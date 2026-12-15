import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { AlertTriangle, FolderTree } from 'lucide-react';

import NavTab, { NavTabList } from './NavTab';

const meta = {
  component: NavTab,
  args: { href: '/browse', active: false, children: 'Browse' },
  decorators: [
    (Story) => (
      <NavTabList>
        <Story />
      </NavTabList>
    ),
  ],
} satisfies Meta<typeof NavTab>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Active: Story = { args: { active: true } };

export const WithIcon: Story = { args: { icon: <FolderTree size={16} /> } };

export const WithCount: Story = { args: { children: 'Files changed', count: 12 } };

export const ActiveWithCount: Story = {
  args: { children: 'Files changed', count: 12, active: true },
};

export const WithWarning: Story = {
  args: {
    children: 'Stack',
    count: 3,
    title: 'A PR in this stack needs restacking',
    extra: <AlertTriangle size={14} color="var(--gh-attention-fg)" aria-label="Needs restack" />,
  },
};
