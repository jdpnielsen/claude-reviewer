'use client';

import { useLayoutEffect, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';

import AuthorBadge from './AuthorBadge';
import { CodeHighlight } from './CodeBlock';
import MarkdownContent from './MarkdownContent';
import { RESOLUTION_MODE_LABELS } from './ResolutionModeSelect';
import type { Comment, CommentWithReplies, EditingComment } from '@/app/prs/[id]/types';
import { canSuggestOn, getLanguage, submitOnModEnter } from '@/app/prs/[id]/utils';
import CopyableText from '@/components/CopyableText';
import { AuthorKind, CommentResolutionMode } from '@/lib/enum';
import { isMirroredAuthor } from '@/lib/mirrored-author';
import { parseComment } from '@/lib/suggestions';

export interface CommentThreadProps {
  item: CommentWithReplies;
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
  insertReplySuggestion: (comment: Comment) => void;
}

function SuggestionBlock({ lines, filePath }: { lines: string[]; filePath: string }) {
  return (
    <div className="suggestion-block">
      <div className="suggestion-block-label">Suggested change</div>
      <CodeHighlight code={lines.join('\n')} language={getLanguage(filePath)} />
    </div>
  );
}

// Edits a comment's or a reply's text in place.
function EditForm({
  editing,
  setEditing,
  save,
}: {
  editing: EditingComment;
  setEditing: Dispatch<SetStateAction<EditingComment | null>>;
  save: () => void;
}) {
  return (
    <div className="edit-comment-form">
      <textarea
        ref={(el) => el?.focus()}
        value={editing.content}
        onChange={(e) => setEditing({ ...editing, content: e.target.value })}
        onKeyDown={submitOnModEnter(save)}
        rows={3}
      />
      <div className="comment-actions">
        <button onClick={save}>Save</button>
        <button className="cancel" onClick={() => setEditing(null)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

export default function CommentThread({
  item: { comment: c, replies },
  editingComment,
  setEditingComment,
  editComment,
  resolveComment,
  deleteComment,
  deleteReply,
  replyingTo,
  setReplyingTo,
  replyContent,
  setReplyContent,
  addReply,
  insertReplySuggestion,
}: CommentThreadProps) {
  const segments = parseComment(c.content);
  const isReplying = replyingTo === c.uuid;

  const replyRef = useRef<HTMLTextAreaElement | null>(null);
  // See NewCommentForm's identical effect - grows the reply box to fit an
  // inserted suggestion instead of scrolling it inside two rows.
  useLayoutEffect(() => {
    const el = replyRef.current;
    if (!isReplying || !el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [isReplying, replyContent]);

  return (
    <div className={`inline-comment ${c.resolved ? 'resolved' : ''}`}>
      {editingComment?.uuid === c.uuid ? (
        <EditForm editing={editingComment} setEditing={setEditingComment} save={editComment} />
      ) : (
        <>
          {(c.author_kind === AuthorKind.Agent || isMirroredAuthor(c.author)) && (
            <div className="comment-author">
              <AuthorBadge comment={c} />
            </div>
          )}
          {c.resolution_mode !== CommentResolutionMode.Fix && (
            <div className={`resolution-mode-badge resolution-mode-${c.resolution_mode}`}>
              {RESOLUTION_MODE_LABELS[c.resolution_mode]}
            </div>
          )}
          {segments.map((segment, i) =>
            segment.type === 'prose' ? (
              <MarkdownContent key={i} className="comment-content" githubRefs>
                {segment.text}
              </MarkdownContent>
            ) : (
              <SuggestionBlock key={i} lines={segment.lines} filePath={c.file_path} />
            ),
          )}
          <div className="comment-buttons">
            {replies.length === 0 && (
              <button
                className="edit-btn"
                onClick={() =>
                  setEditingComment({
                    uuid: c.uuid,
                    content: c.content,
                  })
                }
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
            {/* The id `claude-reviewer comments` prints, so the reviewer can
                point Claude at this thread without quoting it. An optimistic
                comment's temporary id means nothing to the CLI yet. */}
            {c.edited_at && <EditedMark at={c.edited_at} />}
            {!c.uuid.startsWith('temp-') && (
              <CopyableText text={c.uuid} className="comment-id" title="Copy comment ID">
                {c.uuid}
              </CopyableText>
            )}
          </div>
          {/* Replies */}
          {replies.length > 0 && (
            <div className="comment-replies">
              {replies.map((r) => (
                <div
                  key={r.uuid}
                  className={`comment-reply ${r.author_kind === AuthorKind.Agent ? 'reply-claude' : 'reply-human'}`}
                >
                  {/* A mirrored reply's author links back to it on GitHub,
                      where answering it actually reaches its author. */}
                  {r.source_url ? (
                    <a
                      className="reply-author"
                      href={r.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="View on GitHub"
                    >
                      {r.author}:
                    </a>
                  ) : (
                    <span className="reply-author">{r.author}:</span>
                  )}
                  {editingComment?.uuid === r.uuid ? (
                    <EditForm
                      editing={editingComment}
                      setEditing={setEditingComment}
                      save={editComment}
                    />
                  ) : (
                    <>
                      {/* A reply can carry a suggestion too - usually a
                          revised take on one earlier in the thread. */}
                      {parseComment(r.content).map((segment, i) =>
                        segment.type === 'prose' ? (
                          <MarkdownContent key={i} className="reply-content" githubRefs>
                            {segment.text}
                          </MarkdownContent>
                        ) : (
                          <SuggestionBlock key={i} lines={segment.lines} filePath={c.file_path} />
                        ),
                      )}
                      {/* A footer like the comment's. An optimistic reply's
                          temporary id means nothing to the server yet. */}
                      {!r.uuid.startsWith('temp-') && (
                        <div className="comment-buttons reply-buttons">
                          {/* A mirrored reply is a copy of a GitHub comment,
                              so it's edited on GitHub; an edit here would no
                              longer match it. Deleting any reply is fine. */}
                          {!r.source_url && (
                            <button
                              className="edit-btn"
                              onClick={() =>
                                setEditingComment({
                                  uuid: r.uuid,
                                  content: r.content,
                                  replyOf: c.uuid,
                                })
                              }
                            >
                              Edit
                            </button>
                          )}
                          <button
                            className="delete-btn"
                            onClick={() => deleteReply(c.uuid, r.uuid)}
                          >
                            Delete
                          </button>
                          {r.edited_at && <EditedMark at={r.edited_at} />}
                          <CopyableText text={r.uuid} className="comment-id" title="Copy reply ID">
                            {r.uuid}
                          </CopyableText>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
          {/* Reply form */}
          {isReplying ? (
            <div className="reply-form">
              <textarea
                ref={(el) => {
                  replyRef.current = el;
                  el?.focus();
                }}
                placeholder="Write a reply..."
                value={replyContent}
                onChange={(e) => setReplyContent(e.target.value)}
                onKeyDown={submitOnModEnter(() => addReply(c.uuid))}
                rows={2}
              />
              <div className="comment-actions">
                <button onClick={() => addReply(c.uuid)}>Reply</button>
                {canSuggestOn(c) && (
                  <button className="suggest-change-btn" onClick={() => insertReplySuggestion(c)}>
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

// Marks text changed after it was posted - in the web UI, or by an agent's
// `claude-reviewer edit` - so a reviewer who already read it can tell.
// SQLite's CURRENT_TIMESTAMP is UTC without a zone.
function EditedMark({ at }: { at: string }) {
  return (
    <span className="edited-mark" title={`Edited ${at} UTC`}>
      (edited)
    </span>
  );
}
