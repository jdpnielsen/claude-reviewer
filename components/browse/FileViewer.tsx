'use client';

import { Alert, Center, EmptyState, Group, Loader } from '@mantine/core';
import { AlertCircle, CheckCircle, File, MessageSquare, Send } from 'lucide-react';
import { Highlight } from 'prism-react-renderer';

import type { ConversationSummary, ConversationMessage } from '@/app/browse/types';
import ConversationThread from '@/components/browse/ConversationThread';
import CommentComposer from '@/components/shared/CommentComposer';
import { ConversationStatus } from '@/lib/enum';
import { getLanguage } from '@/lib/syntax';
import { useSyntaxTheme } from '@/lib/syntax-theme';

interface FileViewerProps {
  selectedFile: string | null;
  fileContent: string[];
  loading: boolean;
  error: string | null;
  getLineConversations: (lineNumber: number) => ConversationSummary[];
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
  const syntaxTheme = useSyntaxTheme();
  return (
    <div className="browse-main">
      {loading && (
        <Center py={64} c="dimmed" role="status">
          <Group gap="xs">
            <Loader size="sm" />
            Loading...
          </Group>
        </Center>
      )}
      {error && (
        <Alert color="red" icon={<AlertCircle size={16} />} m="md">
          {error}
        </Alert>
      )}

      {!selectedFile && !loading && (
        <Center h="100%">
          <EmptyState
            icon={<File size={48} strokeWidth={1} />}
            description="Select a file to view"
          />
        </Center>
      )}

      {selectedFile && fileContent.length > 0 && (
        <div className="file-viewer">
          <div className="file-header">
            <File size={16} />
            <span>{selectedFile}</span>
          </div>
          <div className="file-content">
            <Highlight
              theme={syntaxTheme}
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

                            <ConversationThread
                              messages={conversationMessages[conv.uuid]}
                              claudeResponding={claudeResponding.has(conv.uuid)}
                              reply={
                                conv.status === ConversationStatus.Resolved
                                  ? undefined
                                  : {
                                      value: replyContent,
                                      onChange: onReplyChange,
                                      onSubmit: () => onAddReply(conv.uuid),
                                    }
                              }
                            />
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
