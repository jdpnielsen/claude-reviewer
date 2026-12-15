'use client';

import { useCommentThreadContext } from './CommentThreadContext';
import InsertSuggestionButton from './InsertSuggestionButton';
import type { Comment } from '@/app/prs/[id]/types';
import { canSuggestOn } from '@/app/prs/[id]/utils';
import CommentComposer from '@/components/shared/CommentComposer';

// The reply box under a CommentThread, while that thread is the one being
// replied to.
export default function ReplyForm({ comment }: { comment: Comment }) {
  const { replyContent, setReplyContent, setReplyingTo, addReply, insertReplySuggestion } =
    useCommentThreadContext();
  return (
    <CommentComposer
      className="reply-form"
      placeholder="Write a reply..."
      value={replyContent}
      onChange={setReplyContent}
      onSubmit={() => addReply(comment.uuid)}
      submitLabel="Reply"
      onCancel={() => {
        setReplyingTo(null);
        setReplyContent('');
      }}
      rows={2}
    >
      {canSuggestOn(comment) && (
        <InsertSuggestionButton onClick={() => insertReplySuggestion(comment)} />
      )}
    </CommentComposer>
  );
}
