import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { KeyboardShortcuts } from './KeyboardShortcuts';

const meta = {
  component: KeyboardShortcuts,
} satisfies Meta<typeof KeyboardShortcuts>;

export default meta;
type Story = StoryObj<typeof meta>;

// Click the button, or press "?", to open the list.
export const Closed: Story = {};

export const Open: Story = {
  args: { defaultOpened: true },
};
