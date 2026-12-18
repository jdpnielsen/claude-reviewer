import type { ReactNode } from 'react';

import {
  CommentThreadContext,
  type CommentThreadActions,
} from '../../components/pr/comments/CommentThreadContext';

// Thread actions that do nothing, for rendering a thread outside the PR page.
export const noopThreadActions: CommentThreadActions = {
  editingComment: null,
  setEditingComment: () => {},
  editComment: () => {},
  resolveComment: () => {},
  deleteComment: () => {},
  deleteReply: () => {},
  replyingTo: null,
  setReplyingTo: () => {},
  replyContent: '',
  setReplyContent: () => {},
  addReply: () => {},
  insertReplySuggestion: () => {},
  insertEditSuggestion: () => {},
};

// Provides noopThreadActions, with `actions` replacing any of them.
export function WithThreadActions({
  actions = {},
  children,
}: {
  actions?: Partial<CommentThreadActions>;
  children: ReactNode;
}) {
  return (
    <CommentThreadContext value={{ ...noopThreadActions, ...actions }}>
      {children}
    </CommentThreadContext>
  );
}
