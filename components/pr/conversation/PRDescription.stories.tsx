import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import { pr } from '../../../.storybook/fixtures';
import PRDescription from './PRDescription';

const meta = {
  component: PRDescription,
  args: { description: pr.description, onSave: fn(async () => {}) },
} satisfies Meta<typeof PRDescription>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithDescription: Story = {};

export const Empty: Story = {
  args: { description: '' },
};

export const Editing: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Edit' }));
  },
};

export const Clamped: Story = {
  args: { clamp: true },
};
