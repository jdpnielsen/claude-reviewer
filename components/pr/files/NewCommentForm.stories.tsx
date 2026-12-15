import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import NewCommentForm from './NewCommentForm';
import { CommentResolutionMode, LineType } from '@/lib/enum';

const meta = {
  component: NewCommentForm,
  args: {
    commentingAt: { file: 'lib/total.ts', startLine: 28, endLine: 28, lineType: LineType.New },
    newComment: '',
    setNewComment: fn(),
    resolutionMode: CommentResolutionMode.Fix,
    setResolutionMode: fn(),
    addComment: fn(),
    onCancel: fn(),
    seedSuggestionLines: ['  return Math.round(sum * 100) / 100;'],
  },
  render: function Render(args) {
    const [newComment, setNewComment] = useState(args.newComment);
    const [resolutionMode, setResolutionMode] = useState(args.resolutionMode);
    return (
      <NewCommentForm
        {...args}
        newComment={newComment}
        setNewComment={setNewComment}
        resolutionMode={resolutionMode}
        setResolutionMode={setResolutionMode}
      />
    );
  },
} satisfies Meta<typeof NewCommentForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SingleLine: Story = {};

export const LineRange: Story = {
  args: {
    commentingAt: { file: 'lib/total.ts', startLine: 23, endLine: 26, lineType: LineType.New },
    seedSuggestionLines: [
      '    if (item.qty < 0) {',
      "      throw new Error('Negative quantity');",
      '    }',
      '    sum += item.price * item.qty;',
    ],
  },
};

export const RemovedAndAddedLines: Story = {
  args: {
    commentingAt: {
      file: 'lib/total.ts',
      startLine: 28,
      endLine: 29,
      lineType: LineType.New,
      pairedStartLine: 24,
      pairedEndLine: 24,
    },
    seedSuggestionLines: ['  return Math.round(sum * 100) / 100;', ''],
  },
};

export const RemovedLine: Story = {
  args: {
    commentingAt: { file: 'lib/total.ts', startLine: 24, endLine: 24, lineType: LineType.Old },
    seedSuggestionLines: [],
  },
};
