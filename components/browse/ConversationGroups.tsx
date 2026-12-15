'use client';

import { Group, Paper, Stack, Text } from '@mantine/core';
import { File } from 'lucide-react';

import type { Conversation, ConversationMessage } from '@/app/browse/types';
import ConversationItem from '@/components/browse/ConversationItem';

interface ConversationGroupsProps {
  groupedConversations: Record<string, Conversation[]>;
  repoPath: string;
  expandedConversation: string | null;
  conversationMessages: Record<string, ConversationMessage[]>;
  replyContent: string;
  claudeResponding: Set<string>;
  claudeError: string | null;
  onToggleConversation: (uuid: string) => void;
  onReplyChange: (value: string) => void;
  onAddReply: (conversationUuid: string) => void;
  onRespondWithClaude: (conversationUuid: string, autoCommit: boolean) => void;
  onResolveConversation: (uuid: string) => void;
  onDeleteConversation: (uuid: string) => void;
}

export default function ConversationGroups({
  groupedConversations,
  repoPath,
  expandedConversation,
  conversationMessages,
  replyContent,
  claudeResponding,
  claudeError,
  onToggleConversation,
  onReplyChange,
  onAddReply,
  onRespondWithClaude,
  onResolveConversation,
  onDeleteConversation,
}: ConversationGroupsProps) {
  return (
    <Stack gap={24}>
      {Object.entries(groupedConversations).map(([filePath, convs]) => (
        <Paper
          key={filePath}
          component="section"
          withBorder
          radius="md"
          style={{ overflow: 'hidden' }}
        >
          <Group
            gap="xs"
            px="md"
            py="sm"
            bg="var(--gh-canvas-subtle)"
            style={{ borderBottom: '1px solid var(--gh-border)' }}
          >
            <File size={14} />
            <Text span ff="monospace" fz="sm">
              {filePath}
            </Text>
            <Text span ml="auto" fz="xs" c="dimmed">
              {convs.length} conversation{convs.length !== 1 ? 's' : ''}
            </Text>
          </Group>
          {convs.map((conv, idx) => (
            <ConversationItem
              key={`${conv.uuid}-${idx}`}
              conv={conv}
              repoPath={repoPath}
              isExpanded={expandedConversation === conv.uuid}
              messages={conversationMessages[conv.uuid]}
              replyContent={replyContent}
              claudeResponding={claudeResponding.has(conv.uuid)}
              claudeError={expandedConversation === conv.uuid ? claudeError : null}
              onToggle={() => onToggleConversation(conv.uuid)}
              onReplyChange={onReplyChange}
              onAddReply={onAddReply}
              onRespondWithClaude={onRespondWithClaude}
              onResolveConversation={onResolveConversation}
              onDeleteConversation={onDeleteConversation}
            />
          ))}
        </Paper>
      ))}
    </Stack>
  );
}
