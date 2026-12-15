'use client';

import { AlertCircle, CheckCircle, File, MessageSquare, Send } from 'lucide-react';
import { Highlight, themes } from 'prism-react-renderer';

import type { Conversation, ConversationMessage } from '@/app/browse/types';
import { getLanguage, githubDarkTheme } from '@/app/browse/utils';
import CommentComposer from '@/components/CommentComposer';
import EmptyState from '@/components/ui/EmptyState';
import ErrorState from '@/components/ui/ErrorState';
import LoadingState from '@/components/ui/LoadingState';
import Spinner from '@/components/ui/Spinner';
import { AuthorKind, ConversationStatus } from '@/lib/enum';

interface FileViewerProps {
  selectedFile: string | null;
  fileContent: string[];
  loading: boolean;
  error: string | null;
  getLineConversations: (lineNumber: number) => Conversation[];
  conversationMessages: Record<string, ConversationMessage[]>;
  claudeResponding: Set<string>;
  commentingAt: number | null;
  newComment: string;
  onLineClick: (lineNumber: number) => void;
  onNewCommentChange: (value: string) => void;
  onCancelComment: () => void;
  onAddComment: () => void;
  onResolveConversation: (uuid: string) => void;
  replyContent: string;
  onReplyChange: (value: string) => void;
  onAddReply: (conversationUuid: string) => void;
}

export default function FileViewer({
  selectedFile,
  fileContent,
  loading,
  error,
  getLineConversations,
  conversationMessages,
  claudeResponding,
  commentingAt,
  newComment,
  onLineClick,
  onNewCommentChange,
  onCancelComment,
  onAddComment,
  onResolveConversation,
  replyContent,
  onReplyChange,
  onAddReply,
}: FileViewerProps) {
  return (
    <div className="browse-main">
      {loading && <LoadingState />}
      {error && <ErrorState>{error}</ErrorState>}

      {!selectedFile && !loading && (
        <EmptyState icon={File}>
          <p>Select a file to view</p>
        </EmptyState>
      )}

      {selectedFile && fileContent.length > 0 && (
        <div className="file-viewer">
          <div className="file-header">
            <File size={16} />
            <span>{selectedFile}</span>
          </div>
          <div className="file-content">
            <Highlight
              theme={githubDarkTheme as typeof themes.dracula}
              code={fileContent.join('\n')}
              language={getLanguage(selectedFile)}
            >
              {({ style, tokens, getLineProps, getTokenProps }) => (
                <pre style={{ ...style, margin: 0, padding: '1rem', background: 'transparent' }}>
                  {tokens.map((line, lineIdx) => {
                    const lineNumber = lineIdx + 1;
                    const lineConversations = getLineConversations(lineNumber);

                    return (
                      <div key={lineIdx}>
                        <div
                          {...getLineProps({ line })}
                          className="code-line"
                          role="button"
                          tabIndex={0}
                          onClick={() => onLineClick(lineNumber)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onLineClick(lineNumber);
                            }
                          }}
                        >
                          <span className="line-number">{lineNumber}</span>
                          <span className="line-content">
                            {line.map((token, tokenIdx) => (
                              <span key={tokenIdx} {...getTokenProps({ token })} />
                            ))}
                          </span>
                          {lineConversations.length > 0 && (
                            <span className="line-comment-indicator">
                              <MessageSquare size={12} />
                            </span>
                          )}
                        </div>

                        {/* Comment Form */}
                        {commentingAt === lineNumber && (
                          <CommentComposer
                            className="new-comment-form"
                            placeholder="Add a comment..."
                            value={newComment}
                            onChange={onNewCommentChange}
                            onSubmit={onAddComment}
                            submitLabel={
                              <>
                                <Send size={14} />
                                Comment
                              </>
                            }
                            onCancel={onCancelComment}
                          />
                        )}

                        {/* Existing Conversations */}
                        {lineConversations.map((conv) => (
                          <div
                            key={conv.uuid}
                            className={`inline-comment ${conv.status === ConversationStatus.Orphaned ? 'orphaned' : ''}`}
                          >
                            <div className="comment-header">
                              <span className="comment-meta">
                                {conv.status === ConversationStatus.Orphaned && (
                                  <span className="orphaned-badge">
                                    <AlertCircle size={12} />
                                    Line changed
                                  </span>
                                )}
                                {conv.message_count} message
                                {conv.message_count !== 1 ? 's' : ''}
                              </span>
                              <div className="comment-actions">
                                <button onClick={() => onResolveConversation(conv.uuid)}>
                                  <CheckCircle size={14} />
                                  Resolve
                                </button>
                              </div>
                            </div>

                            {/* Full conversation - always visible */}
                            {conversationMessages[conv.uuid] && (
                              <div className="conversation-thread">
                                {conversationMessages[conv.uuid].map((msg) => (
                                  <div
                                    key={msg.uuid}
                                    className={`comment-reply ${msg.author_kind === AuthorKind.Agent ? 'reply-claude' : 'reply-human'}`}
                                  >
                                    <span className="reply-author">{msg.author}:</span>
                                    <span className="reply-content">{msg.content}</span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Claude thinking indicator */}
                            {claudeResponding.has(conv.uuid) && (
                              <div className="claude-thinking">
                                <Spinner />
                                <span>Claude is thinking...</span>
                              </div>
                            )}

                            {/* Reply form - always visible for active conversations */}
                            {conv.status !== ConversationStatus.Resolved && (
                              <CommentComposer
                                className="reply-form"
                                placeholder="Reply..."
                                value={replyContent}
                                onChange={onReplyChange}
                                onSubmit={() => onAddReply(conv.uuid)}
                                submitLabel={
                                  <>
                                    <Send size={14} />
                                    Reply
                                  </>
                                }
                                autoFocus={false}
                                disabled={claudeResponding.has(conv.uuid)}
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </pre>
              )}
            </Highlight>
          </div>
        </div>
      )}
    </div>
  );
}
