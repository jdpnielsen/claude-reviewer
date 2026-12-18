import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import { lineThread, makeReply } from '../../../.storybook/fixtures';
import CommentEditForm from './CommentEditForm';
import type { EditingComment } from '@/app/prs/[id]/types';

const meta = {
  component: CommentEditForm,
  args: {
    editing: {
      uuid: lineThread.comment.uuid,
      content: lineThread.comment.content,
      resolutionMode: lineThread.comment.resolution_mode,
    },
    setEditing: fn(),
    save: fn(),
    onInsertSuggestion: fn(),
  },
  render: function Render(args) {
    const [editing, setEditing] = useState<EditingComment | null>(args.editing);
    if (!editing) {
      return <button onClick={() => setEditing(args.editing)}>Edit again</button>;
    }
    return (
      <CommentEditForm
        editing={editing}
        setEditing={setEditing}
        save={args.save}
        onInsertSuggestion={args.onInsertSuggestion}
      />
    );
  },
} satisfies Meta<typeof CommentEditForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Comment: Story = {};

// A comment on removed lines, where a suggestion has nothing to replace.
export const CommentWithoutSuggestion: Story = {
  args: { onInsertSuggestion: undefined },
};

// A reply has no resolution mode.
export const Reply: Story = {
  args: {
    editing: {
      uuid: makeReply().uuid,
      content: makeReply().content,
      replyOf: lineThread.comment.uuid,
    },
  },
};
