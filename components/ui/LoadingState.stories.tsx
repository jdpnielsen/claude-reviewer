import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import LoadingState from './LoadingState';

const meta = {
  component: LoadingState,
} satisfies Meta<typeof LoadingState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const WithText: Story = { args: { children: 'Loading pull requests...' } };
