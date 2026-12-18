'use client';

import { useState } from 'react';

import {
  useAddReplyMutation,
  useDeleteCommentMutation,
  useDeleteReplyMutation,
  useEditCommentMutation,
  useEditReplyMutation,
  useResolveCommentMutation,
} from '@/app/prs/[id]/queries';
import type { Comment, CommitInfo, EditingComment } from '@/app/prs/[id]/types';
import { buildContextUrl, commitFullMessage } from '@/app/prs/[id]/utils';
import type { CommentThreadActions } from '@/components/pr/comments/CommentThreadContext';
import { apiClient } from '@/lib/api-client';
import { confirm } from '@/lib/confirm';
import { CommentTargetType } from '@/lib/enum';
import { useAuthorsQuery } from '@/lib/queries/authors';
import { insertSuggestion } from '@/lib/suggestions';

// The CommentThreadContext value for PR `prId`: the edit and reply state
// shared by every thread on the page, and the mutations behind each thread's
// buttons. `commits` is where a commit message comment's text is looked up,
// to seed a suggestion in a reply.
export function useCommentThreadActions(prId: string, commits: CommitInfo[]): CommentThreadActions {
  const [editingComment, setEditingComment] = useState<EditingComment | null>(null);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyContent, setReplyContent] = useState('');

  const { data: authorsData } = useAuthorsQuery();
  const defaultAuthorName = authorsData?.authors.find((a) => a.isDefaultHuman)?.name ?? 'reviewer';

  const editCommentMutation = useEditCommentMutation(prId);
  const editReplyMutation = useEditReplyMutation(prId);
  const addReplyMutation = useAddReplyMutation(prId);
  const resolveCommentMutation = useResolveCommentMutation(prId);
  const deleteCommentMutation = useDeleteCommentMutation(prId);
  const deleteReplyMutation = useDeleteReplyMutation(prId);

  // The lines "Insert suggestion" in a reply or edit form fills a fence with -
  // like a new comment's, the lines a suggestion there would replace: the comment's range as
  // it reads at the commit it was made against (head for the cumulative
  // view), or the whole commit message. Fetched rather than read from the
  // diff on screen, since the Conversation tab has no diff and the Files tab
  // may be showing a different commit than the comment's.
  // Null when there are none to fetch.
  const suggestionLines = async (comment: Comment): Promise<string[] | null> => {
    if (comment.target_type === CommentTargetType.CommitMessage) {
      const commit = commits.find((c) => c.sha === comment.commit_sha);
      return commit ? commitFullMessage(commit).split('\n') : null;
    }
    try {
      const context = await apiClient.get<{ lines: string[] }>(
        buildContextUrl(
          prId,
          comment.file_path,
          comment.line_number,
          comment.end_line_number,
          comment.commit_sha,
        ),
      );
      return context.lines;
    } catch (e) {
      // Nothing to fill it with - an empty fence would read as "delete these
      // lines", so insert nothing rather than that.
      console.error('Failed to fetch suggestion lines:', e);
      return null;
    }
  };

  return {
    editingComment,
    setEditingComment,
    editComment: () => {
      if (!editingComment || !editingComment.content.trim()) return;
      const { uuid, content, replyOf, resolutionMode } = editingComment;
      if (replyOf) editReplyMutation.mutate({ commentUuid: replyOf, uuid, content });
      else editCommentMutation.mutate({ uuid, content, resolutionMode });
      setEditingComment(null);
    },
    resolveComment: (commentUuid, resolved) =>
      resolveCommentMutation.mutate({ uuid: commentUuid, resolved }),
    deleteComment: async (commentUuid, replyCount) => {
      const message =
        replyCount > 0
          ? `Delete this comment and its ${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}?`
          : 'Delete this comment?';
      if (!(await confirm(message, { danger: true }))) return;
      deleteCommentMutation.mutate(commentUuid);
    },
    deleteReply: async (commentUuid, replyUuid) => {
      if (!(await confirm('Delete this reply?', { danger: true }))) return;
      deleteReplyMutation.mutate({ commentUuid, uuid: replyUuid });
    },
    replyingTo,
    setReplyingTo,
    replyContent,
    setReplyContent,
    addReply: (commentUuid) => {
      if (!replyContent.trim()) return;
      addReplyMutation.mutate({
        commentUuid,
        content: replyContent,
        authorName: defaultAuthorName,
      });
      setReplyContent('');
      setReplyingTo(null);
    },
    insertReplySuggestion: async (comment) => {
      const lines = await suggestionLines(comment);
      if (lines) setReplyContent((prev) => insertSuggestion(prev, lines));
    },
    insertEditSuggestion: async (comment) => {
      const lines = await suggestionLines(comment);
      if (lines) {
        setEditingComment(
          (prev) => prev && { ...prev, content: insertSuggestion(prev.content, lines) },
        );
      }
    },
  };
}
