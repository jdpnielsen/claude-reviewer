import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import PRPageSkeleton from './PRPageSkeleton';

const meta = {
  component: PRPageSkeleton,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof PRPageSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FilesTab: Story = {};

export const OtherTabs: Story = {
  args: { withSidebar: false },
};
