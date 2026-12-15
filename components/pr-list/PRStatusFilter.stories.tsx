import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import PRStatusFilter from './PRStatusFilter';

const meta = {
  component: PRStatusFilter,
  args: { value: 'default', onChange: fn() },
  render: function Render(args) {
    const [value, setValue] = useState(args.value);
    return (
      <PRStatusFilter
        value={value}
        onChange={(v) => {
          setValue(v);
          args.onChange(v);
        }}
      />
    );
  },
} satisfies Meta<typeof PRStatusFilter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Merged: Story = { args: { value: 'merged' } };
