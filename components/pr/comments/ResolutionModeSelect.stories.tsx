import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import ResolutionModeSelect from './ResolutionModeSelect';
import { CommentResolutionMode } from '@/lib/enum';

const meta = {
  component: ResolutionModeSelect,
  args: { value: CommentResolutionMode.Fix, onChange: fn() },
  render: function Render(args) {
    const [value, setValue] = useState(args.value);
    return (
      <ResolutionModeSelect
        value={value}
        onChange={(next) => {
          args.onChange(next);
          setValue(next);
        }}
      />
    );
  },
} satisfies Meta<typeof ResolutionModeSelect>;

export default meta;
type Story = StoryObj<typeof meta>;

export const JustFixIt: Story = {};

export const Discuss: Story = {
  args: { value: CommentResolutionMode.Discuss },
};

export const FixIfAgreed: Story = {
  args: { value: CommentResolutionMode.FixIfAgreed },
};
