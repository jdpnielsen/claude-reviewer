import { useState, type ReactNode } from 'react';
import { fn } from 'storybook/test';

import type { EditingComment } from '../app/prs/[id]/types';
import {
  CommentThreadContext,
  type CommentThreadActions,
} from '../components/pr/comments/CommentThreadContext';

// Provides CommentThreadActions backed by local state, so a story's threads
// can be edited and replied to. The mutations are storybook/test spies and
// change nothing; they show up in the Actions panel.
export function StoryThreadActions({
  initial = {},
  children,
}: {
  initial?: { editingComment?: EditingComment | null; replyingTo?: string | null };
  children: ReactNode;
}) {
  const [editingComment, setEditingComment] = useState<EditingComment | null>(
    initial.editingComment ?? null,
  );
  const [replyingTo, setReplyingTo] = useState<string | null>(initial.replyingTo ?? null);
  const [replyContent, setReplyContent] = useState('');
  const [spies] = useState(() => ({
    editComment: fn().mockName('editComment'),
    resolveComment: fn().mockName('resolveComment'),
    deleteComment: fn().mockName('deleteComment'),
    deleteReply: fn().mockName('deleteReply'),
    addReply: fn().mockName('addReply'),
    insertReplySuggestion: fn().mockName('insertReplySuggestion'),
    insertEditSuggestion: fn().mockName('insertEditSuggestion'),
  }));
  const actions: CommentThreadActions = {
    ...spies,
    editingComment,
    setEditingComment,
    replyingTo,
    setReplyingTo,
    replyContent,
    setReplyContent,
  };
  return <CommentThreadContext value={actions}>{children}</CommentThreadContext>;
}

// A decorator form of StoryThreadActions.
export const withThreadActions = (Story: () => ReactNode) => (
  <StoryThreadActions>
    <Story />
  </StoryThreadActions>
);
