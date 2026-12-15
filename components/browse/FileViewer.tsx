'use client';

import {
  Alert,
  Badge,
  Box,
  Button,
  Center,
  EmptyState,
  Group,
  Loader,
  Paper,
  Text,
} from '@mantine/core';
import { AlertCircle, CheckCircle, File, MessageSquare, Send } from 'lucide-react';
import { Highlight } from 'prism-react-renderer';

import classes from './FileViewer.module.css';
import type { ConversationSummary, ConversationMessage } from '@/app/browse/types';
import ConversationThread from '@/components/browse/ConversationThread';
import CommentComposer from '@/components/shared/CommentComposer';
import { ACTION_PROPS } from '@/components/shared/ui/actionProps';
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
    <Paper className={classes.main} withBorder radius="md">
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
        <div className={classes.viewer}>
          <Group className={classes.header} gap="xs" fz="sm">
            <File size={16} />
            <span>{selectedFile}</span>
          </Group>
          <div className={classes.content}>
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
                          className={classes.line}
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
                          <span className={classes.lineNumber}>{lineNumber}</span>
                          <span className={classes.lineContent}>
                            {line.map((token, tokenIdx) => (
                              <span key={tokenIdx} {...getTokenProps({ token })} />
                            ))}
                          </span>
                          {lineConversations.length > 0 && (
                            <Box component="span" px="xs" c="var(--gh-accent-fg)">
                              <MessageSquare size={12} />
                            </Box>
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
                          <Paper
                            key={conv.uuid}
                            component="section"
                            aria-label={`Conversation on line ${lineNumber}`}
                            className={classes.conversation}
                            data-orphaned={conv.status === ConversationStatus.Orphaned || undefined}
                            withBorder
                            p="sm"
                          >
                            <Group justify="space-between" mb="xs">
                              <Group gap="xs" fz="xs" c="dimmed">
                                {conv.status === ConversationStatus.Orphaned && (
                                  <Badge
                                    size="sm"
                                    variant="light"
                                    color="yellow"
                                    tt="none"
                                    leftSection={<AlertCircle size={12} />}
                                  >
                                    Line changed
                                  </Badge>
                                )}
                                <Text span inherit>
                                  {conv.message_count} message
                                  {conv.message_count !== 1 ? 's' : ''}
                                </Text>
                              </Group>
                              <Button
                                {...ACTION_PROPS}
                                leftSection={<CheckCircle size={14} />}
                                onClick={() => onResolveConversation(conv.uuid)}
                              >
                                Resolve
                              </Button>
                            </Group>

                            <Box className={classes.thread}>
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
                            </Box>
                          </Paper>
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
    </Paper>
  );
}
