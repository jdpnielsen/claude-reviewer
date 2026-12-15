import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Check, Combine } from 'lucide-react';
import { useState } from 'react';
import { fn } from 'storybook/test';

import ToggleButton from './ToggleButton';

const meta = {
  component: ToggleButton,
  args: {
    active: false,
    onClick: fn(),
    icon: <Check size={14} />,
    children: 'Mark reviewed',
    title: 'Mark this file as reviewed',
  },
} satisfies Meta<typeof ToggleButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Off: Story = {};

export const On: Story = {
  args: { active: true, children: 'Reviewed', title: 'Marked reviewed' },
};

export const Compact: Story = {
  args: {
    compact: true,
    icon: <Combine size={14} />,
    children: 'Autosquash preview',
    ariaLabel: 'Autosquash preview',
    title: undefined,
  },
};

// Keeps the width of "Mark reviewed" while showing "Reviewed".
export const Interactive: Story = {
  args: { labels: ['Mark reviewed', 'Reviewed'] },
  render: function Render(args) {
    const [active, setActive] = useState(false);
    return (
      <ToggleButton {...args} active={active} onClick={() => setActive((a) => !a)}>
        {active ? 'Reviewed' : 'Mark reviewed'}
      </ToggleButton>
    );
  },
};
