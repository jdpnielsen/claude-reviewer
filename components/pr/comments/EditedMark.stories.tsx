import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import EditedMark from './EditedMark';

const meta = {
  component: EditedMark,
  args: { at: '2026-12-11 10:12:00' },
} satisfies Meta<typeof EditedMark>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
