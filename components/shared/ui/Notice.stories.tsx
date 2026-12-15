import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import Notice from './Notice';

const meta = {
  component: Notice,
  args: {
    tone: 'warning',
    children: 'This commit is no longer part of the PR - showing the latest diff instead.',
  },
} satisfies Meta<typeof Notice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Warning: Story = {};

export const Dismissible: Story = {
  args: { onDismiss: fn() },
};

export const Danger: Story = {
  args: {
    tone: 'danger',
    children: "This PR's repository is no longer at /Users/dev/projects/shop.",
  },
};
