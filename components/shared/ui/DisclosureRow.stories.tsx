import { Paper, Text } from '@mantine/core';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import DisclosureRow from './DisclosureRow';

const meta = {
  component: DisclosureRow,
  args: {
    className: 'file-header-left',
    expanded: false,
    onToggle: fn(),
    children: (
      <Text span ff="monospace" fz="sm">
        lib/total.ts
      </Text>
    ),
  },
} satisfies Meta<typeof DisclosureRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Collapsed: Story = {};

export const Expanded: Story = { args: { expanded: true } };

// Keeps expanded in state so clicking the row toggles it.
export const Interactive: Story = {
  render: function Render(args) {
    const [expanded, setExpanded] = useState(false);
    return (
      <Paper withBorder p="sm">
        <DisclosureRow {...args} expanded={expanded} onToggle={() => setExpanded((e) => !e)} />
        {expanded && (
          <Text fz="sm" c="dimmed" mt="sm">
            The section below the row.
          </Text>
        )}
      </Paper>
    );
  },
};
