'use client';

import AuthorBadge from './AuthorBadge';
import CommentBody from './CommentBody';
import CommentEditForm from './CommentEditForm';
import CommentReply from './CommentReply';
import { useCommentThreadContext } from './CommentThreadContext';
import EditedMark from './EditedMark';
import ReplyForm from './ReplyForm';
import ResolutionModeBadge from './ResolutionModeBadge';
import type { CommentWithReplies } from '@/app/prs/[id]/types';
import CopyableText from '@/components/shared/ui/CopyableText';
import { AuthorKind } from '@/lib/enum';
import { isMirroredAuthor } from '@/lib/mirrored-author';

export interface CommentThreadProps {
  item: CommentWithReplies;
}

// A comment with its replies, actions and reply form. The edit and reply
// state comes from CommentThreadContext.
export default function CommentThread({ item: { comment: c, replies } }: CommentThreadProps) {
  const {
    editingComment,
    setEditingComment,
    editComment,
    resolveComment,
    deleteComment,
    replyingTo,
    setReplyingTo,
  } = useCommentThreadContext();

  return (
    <div className={`inline-comment ${c.resolved ? 'resolved' : ''}`}>
      {editingComment?.uuid === c.uuid ? (
        <CommentEditForm
          editing={editingComment}
          setEditing={setEditingComment}
          save={editComment}
        />
      ) : (
        <>
          {(c.author_kind === AuthorKind.Agent || isMirroredAuthor(c.author)) && (
            <div className="comment-author">
              <AuthorBadge comment={c} />
            </div>
          )}
          <ResolutionModeBadge mode={c.resolution_mode} as="div" />
          <CommentBody content={c.content} filePath={c.file_path} className="comment-content" />
          <div className="comment-buttons">
            {replies.length === 0 && (
              <button
                className="edit-btn"
                onClick={() => setEditingComment({ uuid: c.uuid, content: c.content })}
              >
                Edit
              </button>
            )}
            <button className="resolve-btn" onClick={() => resolveComment(c.uuid, !c.resolved)}>
              {c.resolved ? 'Unresolve' : 'Resolve'}
            </button>
            <button className="delete-btn" onClick={() => deleteComment(c.uuid, replies.length)}>
              Delete
            </button>
            {c.edited_at && <EditedMark at={c.edited_at} />}
            {/* The id `claude-reviewer comments` prints, so the reviewer can
                point Claude at this thread without quoting it. An optimistic
                comment's temporary id means nothing to the CLI yet. */}
            {!c.uuid.startsWith('temp-') && (
              <CopyableText text={c.uuid} className="comment-id" title="Copy comment ID">
                {c.uuid}
              </CopyableText>
            )}
          </div>
          {replies.length > 0 && (
            <div className="comment-replies">
              {replies.map((r) => (
                <CommentReply key={r.uuid} comment={c} reply={r} />
              ))}
            </div>
          )}
          {replyingTo === c.uuid ? (
            <ReplyForm comment={c} />
          ) : (
            <button className="reply-btn" onClick={() => setReplyingTo(c.uuid)}>
              Reply
            </button>
          )}
        </>
      )}
    </div>
  );
}
