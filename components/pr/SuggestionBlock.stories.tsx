import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import SuggestionBlock from './SuggestionBlock';

const meta = {
  component: SuggestionBlock,
  args: {
    lines: ["    if (item.qty < 0) throw new Error('Negative quantity');"],
    filePath: 'lib/total.ts',
  },
} satisfies Meta<typeof SuggestionBlock>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SingleLine: Story = {};

export const MultipleLines: Story = {
  args: {
    lines: [
      'export function orderTotal(items: LineItem[]): number {',
      '  const cents = items.reduce((sum, item) => sum + item.priceCents * item.qty, 0);',
      '  return cents / 100;',
      '}',
    ],
  },
};

export const Markdown: Story = {
  args: {
    lines: ['Use `orderTotal()` for a cart total and `discounted()` to apply a discount.'],
    filePath: 'README.md',
  },
};

export const EmptyDeletesLines: Story = {
  args: { lines: [] },
};
