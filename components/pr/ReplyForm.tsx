'use client';

import { useCommentThreadContext } from './CommentThreadContext';
import type { Comment } from '@/app/prs/[id]/types';
import { canSuggestOn, submitOnModEnter } from '@/app/prs/[id]/utils';
import AutoGrowTextarea from '@/components/ui/AutoGrowTextarea';

// The reply box under a CommentThread, while that thread is the one being
// replied to.
export default function ReplyForm({ comment }: { comment: Comment }) {
  const { replyContent, setReplyContent, setReplyingTo, addReply, insertReplySuggestion } =
    useCommentThreadContext();
  return (
    <div className="reply-form">
      <AutoGrowTextarea
        focused
        placeholder="Write a reply..."
        value={replyContent}
        onChange={(e) => setReplyContent(e.target.value)}
        onKeyDown={submitOnModEnter(() => addReply(comment.uuid))}
        rows={2}
      />
      <div className="comment-actions">
        <button onClick={() => addReply(comment.uuid)}>Reply</button>
        {canSuggestOn(comment) && (
          <button className="suggest-change-btn" onClick={() => insertReplySuggestion(comment)}>
            Insert suggestion
          </button>
        )}
        <button
          className="cancel"
          onClick={() => {
            setReplyingTo(null);
            setReplyContent('');
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
