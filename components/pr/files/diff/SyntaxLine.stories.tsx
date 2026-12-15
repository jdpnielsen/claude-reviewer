import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import SyntaxLine from './SyntaxLine';

const meta = {
  component: SyntaxLine,
  args: { code: '  return Math.round(sum * 100) / 100;', language: 'typescript' },
} satisfies Meta<typeof SyntaxLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TypeScript: Story = {};

export const Import: Story = {
  args: { code: "import { orderTotal, type LineItem } from './total';" },
};

export const Markdown: Story = {
  args: { code: '# Shop', language: 'markdown' },
};
