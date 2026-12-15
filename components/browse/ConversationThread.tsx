'use client';

import { Group, Loader, Paper, Stack, Text } from '@mantine/core';
import { Send } from 'lucide-react';

import classes from './ConversationThread.module.css';
import type { ConversationMessage } from '@/app/browse/types';
import CommentComposer from '@/components/shared/CommentComposer';
import { AuthorKind } from '@/lib/enum';
import { formatDateTime } from '@/lib/format';

interface ConversationThreadProps {
  // Undefined while the messages are loading.
  messages: ConversationMessage[] | undefined;
  claudeResponding: boolean;
  // The reply box's state, or undefined for a resolved conversation, which
  // takes no replies.
  reply?: {
    value: string;
    onChange: (value: string) => void;
    onSubmit: () => void;
  };
}

// A repo conversation's messages, with a reply box below them. The reply
// box is disabled while Claude is responding.
export default function ConversationThread({
  messages,
  claudeResponding,
  reply,
}: ConversationThreadProps) {
  return (
    <Stack gap="xs" fz="sm">
      {messages?.map((msg) => (
        <Paper
          key={msg.uuid}
          withBorder
          px="sm"
          py="xs"
          bg={msg.author_kind === AuthorKind.Agent ? 'var(--gh-surface)' : 'var(--gh-canvas)'}
        >
          <Text span inherit fw={600} mr="xs">
            {msg.author}
          </Text>
          <Text span inherit className={classes.content}>
            {msg.content}
          </Text>
          <Text fz="xs" c="dimmed" mt={4}>
            {formatDateTime(msg.created_at)}
          </Text>
        </Paper>
      ))}
      {claudeResponding && (
        <Group className={classes.thinking} gap="xs" p="sm">
          <Loader size={14} />
          Claude is thinking...
        </Group>
      )}
      {reply && (
        <CommentComposer
          className="reply-form"
          placeholder="Write a reply..."
          value={reply.value}
          onChange={reply.onChange}
          onSubmit={reply.onSubmit}
          submitLabel={
            <>
              <Send size={14} />
              Reply
            </>
          }
          autoFocus={false}
          disabled={claudeResponding}
        />
      )}
    </Stack>
  );
}
