import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import CodeBlock from './CodeBlock';

const meta = {
  component: CodeBlock,
  args: {
    className: 'language-ts',
    children: [
      'export function discounted(items: LineItem[], percent: number): number {',
      '  return orderTotal(items) * (1 - percent / 100);',
      '}',
      '',
    ].join('\n'),
  },
} satisfies Meta<typeof CodeBlock>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Fenced: Story = {};

export const NoLanguage: Story = {
  args: { className: 'language-', children: 'pnpm test\n' },
};

export const Inline: Story = {
  args: { className: undefined, children: 'orderTotal()' },
};
