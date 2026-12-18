'use client';

import { createContext, useContext } from 'react';
import type { Dispatch, SetStateAction } from 'react';

import type { Comment, EditingComment } from '@/app/prs/[id]/types';

// State and handlers every CommentThread on the page uses: one comment or
// reply is edited at a time, and one thread has its reply form open. The PR
// page provides them once (see useCommentThreadActions); a context rather
// than props because the threads sit several components deep - in
// FileDiffCard's diff rows, in CommitMessagePanel, and in ConversationTab's
// ThreadRows.
export interface CommentThreadActions {
  editingComment: EditingComment | null;
  setEditingComment: Dispatch<SetStateAction<EditingComment | null>>;
  editComment: () => void;
  resolveComment: (commentUuid: string, resolved: boolean) => void;
  deleteComment: (commentUuid: string, replyCount: number) => void;
  deleteReply: (commentUuid: string, replyUuid: string) => void;
  replyingTo: string | null;
  setReplyingTo: Dispatch<SetStateAction<string | null>>;
  replyContent: string;
  setReplyContent: Dispatch<SetStateAction<string>>;
  addReply: (commentUuid: string) => void;
  // Insert a ```suggestion fence for `comment`'s lines into the reply or
  // edit form's text.
  insertReplySuggestion: (comment: Comment) => void;
  insertEditSuggestion: (comment: Comment) => void;
}

export const CommentThreadContext = createContext<CommentThreadActions | null>(null);

export function useCommentThreadContext(): CommentThreadActions {
  const actions = useContext(CommentThreadContext);
  if (!actions) {
    throw new Error('useCommentThreadContext must be used inside a CommentThreadContext provider');
  }
  return actions;
}
