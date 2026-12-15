import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import InsertSuggestionButton from './InsertSuggestionButton';

const meta = {
  component: InsertSuggestionButton,
  args: { onClick: fn() },
} satisfies Meta<typeof InsertSuggestionButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Disabled: Story = {
  args: { onClick: undefined, disabledReason: 'Suggestions need a line on the new side' },
};
