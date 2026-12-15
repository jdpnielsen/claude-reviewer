import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import DisclosureRow from './DisclosureRow';

const meta = {
  component: DisclosureRow,
  args: {
    className: 'thread-location',
    expanded: false,
    onToggle: fn(),
    children: <span className="thread-file">lib/total.ts</span>,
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
      <div className="thread-row">
        <DisclosureRow {...args} expanded={expanded} onToggle={() => setExpanded((e) => !e)} />
        {expanded && <div className="thread-preview">The section below the row.</div>}
      </div>
    );
  },
};
