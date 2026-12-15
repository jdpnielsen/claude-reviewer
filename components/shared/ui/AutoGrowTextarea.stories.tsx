import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';

import AutoGrowTextarea from './AutoGrowTextarea';

const meta = {
  component: AutoGrowTextarea,
  args: {
    value: '',
    placeholder: 'Leave a comment',
    className: 'comment-textarea',
    rows: 3,
    style: { width: '100%' },
  },
  // The textarea is controlled, so the stories keep its value in state.
  render: function Render(args) {
    const [value, setValue] = useState(args.value);
    return <AutoGrowTextarea {...args} value={value} onChange={(e) => setValue(e.target.value)} />;
  },
} satisfies Meta<typeof AutoGrowTextarea>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const MultiLineSuggestion: Story = {
  args: {
    value: [
      'A guard clause reads better here:',
      '',
      '```suggestion',
      '    if (item.qty < 0) {',
      "      throw new Error('Negative quantity');",
      '    }',
      '```',
    ].join('\n'),
  },
};

export const Focused: Story = {
  args: { focused: true },
};
