'use client';

import CommentBody from './CommentBody';
import CommentEditForm from './CommentEditForm';
import { useCommentThreadContext } from './CommentThreadContext';
import EditedMark from './EditedMark';
import type { Comment, CommentReply as Reply } from '@/app/prs/[id]/types';
import CopyableText from '@/components/shared/ui/CopyableText';
import { AuthorKind } from '@/lib/enum';

// One reply in a CommentThread.
export default function CommentReply({ comment, reply }: { comment: Comment; reply: Reply }) {
  const { editingComment, setEditingComment, editComment, deleteReply } = useCommentThreadContext();
  return (
    <div
      className={`comment-reply ${reply.author_kind === AuthorKind.Agent ? 'reply-claude' : 'reply-human'}`}
    >
      {/* A mirrored reply's author links back to it on GitHub, where
          answering it actually reaches its author. */}
      {reply.source_url ? (
        <a
          className="reply-author"
          href={reply.source_url}
          target="_blank"
          rel="noopener noreferrer"
          title="View on GitHub"
        >
          {reply.author}:
        </a>
      ) : (
        <span className="reply-author">{reply.author}:</span>
      )}
      {editingComment?.uuid === reply.uuid ? (
        <CommentEditForm
          editing={editingComment}
          setEditing={setEditingComment}
          save={editComment}
        />
      ) : (
        <>
          {/* A reply can carry a suggestion too - usually a revised take on
              one earlier in the thread. */}
          <CommentBody
            content={reply.content}
            filePath={comment.file_path}
            className="reply-content"
          />
          {/* A footer like the comment's. An optimistic reply's temporary id
              means nothing to the server yet. */}
          {!reply.uuid.startsWith('temp-') && (
            <div className="comment-buttons reply-buttons">
              {/* A mirrored reply is a copy of a GitHub comment, so it's
                  edited on GitHub; an edit here would no longer match it.
                  Deleting any reply is fine. */}
              {!reply.source_url && (
                <button
                  className="edit-btn"
                  onClick={() =>
                    setEditingComment({
                      uuid: reply.uuid,
                      content: reply.content,
                      replyOf: comment.uuid,
                    })
                  }
                >
                  Edit
                </button>
              )}
              <button className="delete-btn" onClick={() => deleteReply(comment.uuid, reply.uuid)}>
                Delete
              </button>
              {reply.edited_at && <EditedMark at={reply.edited_at} />}
              <CopyableText text={reply.uuid} className="comment-id" title="Copy reply ID">
                {reply.uuid}
              </CopyableText>
            </div>
          )}
        </>
      )}
    </div>
  );
}
