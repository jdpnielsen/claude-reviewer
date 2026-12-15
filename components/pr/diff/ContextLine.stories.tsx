import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import ContextLine from './ContextLine';

const meta = {
  component: ContextLine,
  decorators: [
    (Story) => (
      <div className="file-diff">
        <div className="diff-content">
          <Story />
        </div>
      </div>
    ),
  ],
  args: {
    lineNum: 18,
    code: '  qty: number;',
    language: 'typescript',
  },
} satisfies Meta<typeof ContextLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TypeScript: Story = {};

export const Markdown: Story = {
  args: { lineNum: 6, code: '## Development', language: 'markdown' },
};

export const BlankLine: Story = {
  args: { lineNum: 19, code: '' },
};
