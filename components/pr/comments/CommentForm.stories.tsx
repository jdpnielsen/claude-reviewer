import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import CommentForm from './CommentForm';
import { CommentResolutionMode } from '@/lib/enum';

const meta = {
  component: CommentForm,
  args: {
    placeholder: 'Write a comment...',
    value: '',
    setValue: fn(),
    resolutionMode: CommentResolutionMode.Fix,
    setResolutionMode: fn(),
    onSubmit: fn(),
    onCancel: fn(),
    suggestionLines: ['  return Math.round(sum * 100) / 100;'],
  },
  render: function Render(args) {
    const [value, setValue] = useState(args.value);
    const [resolutionMode, setResolutionMode] = useState(args.resolutionMode);
    return (
      <CommentForm
        {...args}
        value={value}
        setValue={setValue}
        resolutionMode={resolutionMode}
        setResolutionMode={setResolutionMode}
      />
    );
  },
} satisfies Meta<typeof CommentForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const WithText: Story = {
  args: {
    value: 'Could this round half-cents up instead of to even?',
    resolutionMode: CommentResolutionMode.Discuss,
  },
};

export const WithRangeLabel: Story = {
  args: { label: 'Commenting on lines 23–26' },
};

export const NoSuggestions: Story = {
  args: {
    suggestionLines: null,
    noSuggestionReason: 'Only added lines can have suggestions.',
  },
};

export const OnCommitMessage: Story = {
  args: {
    placeholder: 'Comment on this commit message...',
    suggestionLines: ['Add orderTotal()', '', 'Sums line items and rounds the result to cents.'],
  },
};
