import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import ErrorState from './ErrorState';

const meta = {
  component: ErrorState,
  args: { children: 'PR not found' },
} satisfies Meta<typeof ErrorState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
