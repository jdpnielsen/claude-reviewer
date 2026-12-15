import { Button } from '@mantine/core';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import CommentComposer from './CommentComposer';

const meta = {
  component: CommentComposer,
  args: {
    className: 'new-comment-form',
    placeholder: 'Leave a comment...',
    value: '',
    onChange: fn(),
    onSubmit: fn(),
    submitLabel: 'Add Comment',
    onCancel: fn(),
    autoFocus: false,
  },
  // Keeps the value in state so typing updates the textarea.
  render: function Render(args) {
    const [value, setValue] = useState(args.value);
    return <CommentComposer {...args} value={value} onChange={setValue} />;
  },
} satisfies Meta<typeof CommentComposer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NewComment: Story = {
  args: { label: 'Commenting on lines 12-14' },
};

export const Reply: Story = {
  args: { className: 'reply-form', placeholder: 'Write a reply...', submitLabel: 'Reply', rows: 2 },
};

export const WithoutCancel: Story = {
  args: { className: 'reply-form', submitLabel: 'Send', onCancel: undefined },
};

export const Disabled: Story = {
  args: {
    className: 'reply-form',
    value: 'Can you rename this?',
    submitLabel: 'Reply',
    onCancel: undefined,
    disabled: true,
  },
};

export const WithExtraActions: Story = {
  args: {
    children: (
      <Button size="xs" variant="default">
        Insert suggestion
      </Button>
    ),
  },
};
