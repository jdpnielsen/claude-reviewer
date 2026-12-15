'use client';

import { Box, Button, Group, Loader, Paper, Text } from '@mantine/core';
import {
  Bot,
  CheckCircle,
  Clock,
  AlertCircle,
  File,
  GitCommit,
  MessageSquare,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';

import classes from './ConversationItem.module.css';
import type { Conversation, ConversationMessage } from '@/app/browse/types';
import ConversationThread from '@/components/browse/ConversationThread';
import { ACTION_PROPS, DELETE_PROPS } from '@/components/shared/ui/actionProps';
import DisclosureRow from '@/components/shared/ui/DisclosureRow';
import { ConversationStatus } from '@/lib/enum';
import { formatDateTime } from '@/lib/format';

function StatusIcon({ conv }: { conv: Conversation }) {
  if (conv.status === ConversationStatus.Resolved) {
    return (
      <Box component="span" c="dimmed" display="flex" role="img" aria-label="Resolved">
        <CheckCircle size={14} />
      </Box>
    );
  }
  if (conv.status === ConversationStatus.Orphaned || !conv.file_exists) {
    return (
      <Box
        component="span"
        c="var(--gh-attention-fg)"
        display="flex"
        role="img"
        aria-label="Orphaned"
      >
        <AlertCircle size={14} />
      </Box>
    );
  }
  return (
    <Box component="span" c="var(--gh-success-fg)" display="flex" role="img" aria-label="Active">
      <Clock size={14} />
    </Box>
  );
}

const CLAUDE_PROPS = { size: 'compact-sm', variant: 'gradient', fz: 'xs' } as const;

interface ConversationItemProps {
  conv: Conversation;
  repoPath: string;
  isExpanded: boolean;
  messages: ConversationMessage[] | undefined;
  replyContent: string;
  claudeResponding: boolean;
  claudeError: string | null;
  onToggle: () => void;
  onReplyChange: (value: string) => void;
  onAddReply: (conversationUuid: string) => void;
  onRespondWithClaude: (conversationUuid: string, autoCommit: boolean) => void;
  onResolveConversation: (uuid: string) => void;
  onDeleteConversation: (uuid: string) => void;
}

export default function ConversationItem({
  conv,
  repoPath,
  isExpanded,
  messages,
  replyContent,
  claudeResponding,
  claudeError,
  onToggle,
  onReplyChange,
  onAddReply,
  onRespondWithClaude,
  onResolveConversation,
  onDeleteConversation,
}: ConversationItemProps) {
  return (
    <Box className={classes.item} data-status={conv.status}>
      <DisclosureRow className={classes.summary} expanded={isExpanded} onToggle={onToggle}>
        <StatusIcon conv={conv} />
        <Text span ff="monospace" fz="sm">
          Line {conv.current_line_number || conv.line_number}
        </Text>
        {conv.current_line_number && conv.current_line_number !== conv.line_number && (
          <Text span fz="xs" c="dimmed">
            (was {conv.line_number})
          </Text>
        )}
        <Group gap="md" ml="auto" c="dimmed" fz="xs" wrap="nowrap">
          <Group component="span" gap={4} wrap="nowrap">
            <MessageSquare size={12} />
            {conv.message_count || 0}
          </Group>
          <span>{formatDateTime(conv.created_at)}</span>
        </Group>
      </DisclosureRow>

      {conv.latest_message && !isExpanded && (
        <Text className={classes.preview} fz="sm" c="dimmed" truncate>
          <Text span inherit fw={500} mr="xs">
            {conv.latest_message.author}:
          </Text>
          {conv.latest_message.content}
        </Text>
      )}

      {isExpanded && (
        <Box className={classes.messages}>
          <ConversationThread
            messages={messages}
            claudeResponding={claudeResponding}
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
          {claudeError && (
            <Paper withBorder px="sm" py="xs" mt="xs" fz="xs" c="dimmed">
              {claudeError}
            </Paper>
          )}
          <Group className={classes.actions} gap="xs">
            {conv.status !== ConversationStatus.Resolved && conv.file_exists && (
              <>
                <Button
                  {...CLAUDE_PROPS}
                  gradient={{ from: 'var(--gh-claude)', to: 'var(--gh-claude-emphasis)', deg: 135 }}
                  leftSection={claudeResponding ? <Loader size={14} /> : <Bot size={14} />}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRespondWithClaude(conv.uuid, false);
                  }}
                  disabled={claudeResponding}
                >
                  {claudeResponding ? 'Thinking...' : 'Ask Claude'}
                </Button>
                <Button
                  {...CLAUDE_PROPS}
                  gradient={{ from: '#6e40c9', to: '#553098', deg: 135 }}
                  leftSection={claudeResponding ? <Loader size={14} /> : <GitCommit size={14} />}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRespondWithClaude(conv.uuid, true);
                  }}
                  disabled={claudeResponding}
                >
                  Ask & Commit
                </Button>
              </>
            )}
            {conv.status !== ConversationStatus.Resolved && (
              <Button
                {...ACTION_PROPS}
                leftSection={<CheckCircle size={14} />}
                onClick={(e) => {
                  e.stopPropagation();
                  onResolveConversation(conv.uuid);
                }}
              >
                Resolve
              </Button>
            )}
            <Button
              {...DELETE_PROPS}
              leftSection={<Trash2 size={14} />}
              onClick={(e) => {
                e.stopPropagation();
                onDeleteConversation(conv.uuid);
              }}
            >
              Delete
            </Button>
            {conv.file_exists && (
              <Button
                {...ACTION_PROPS}
                component={Link}
                href={`/browse?repo=${encodeURIComponent(repoPath)}&file=${encodeURIComponent(conv.file_path)}&line=${conv.current_line_number || conv.line_number}`}
                leftSection={<File size={14} />}
                onClick={(e) => e.stopPropagation()}
              >
                View in File
              </Button>
            )}
          </Group>
        </Box>
      )}
    </Box>
  );
}
