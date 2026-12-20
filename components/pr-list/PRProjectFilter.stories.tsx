import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import PRProjectFilter from './PRProjectFilter';

const meta = {
  component: PRProjectFilter,
  args: {
    projects: [
      { path: '/Users/dev/github/claude-reviewer', name: 'claude-reviewer' },
      { path: '/Users/dev/github/dashboard', name: 'dashboard' },
      { path: '/Users/dev/work/dashboard', name: 'dashboard' },
    ],
    value: null,
    onChange: fn(),
  },
  render: function Render(args) {
    const [value, setValue] = useState(args.value);
    return (
      <PRProjectFilter
        {...args}
        value={value}
        onChange={(v) => {
          setValue(v);
          args.onChange(v);
        }}
      />
    );
  },
} satisfies Meta<typeof PRProjectFilter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllProjects: Story = {};

export const OneProject: Story = { args: { value: '/Users/dev/github/claude-reviewer' } };
