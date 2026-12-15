import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { pr } from '../../../.storybook/fixtures';
import CollapsibleDescription from './CollapsibleDescription';

const longDescription = [
  'Adds `orderTotal()` and applies percentage discounts to carts.',
  '',
  '## Why',
  '',
  'Checkout summed line items in three places, each rounding differently. This moves the sum into one function.',
  '',
  '## Changes',
  '',
  '- `orderTotal()` sums line items and rounds to cents',
  '- `discounted()` applies a percentage discount',
  '- Negative quantities throw',
  '- Removes `lib/legacy/sum.ts`',
  '',
  '## Testing',
  '',
  '```sh',
  'pnpm test lib/total',
  '```',
  '',
  'Fixes #12',
].join('\n');

const meta = {
  component: CollapsibleDescription,
  args: { description: longDescription },
} satisfies Meta<typeof CollapsibleDescription>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Long: Story = {};

export const Short: Story = {
  args: { description: 'Adds `orderTotal()`.' },
};

export const FixtureDescription: Story = {
  args: { description: pr.description },
};
