'use client';

import { Alert, Anchor, Center, EmptyState, Group, Loader, Stack } from '@mantine/core';
import { AlertCircle, MessageSquare } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

import type { Conversation, ConversationMessage } from '@/app/browse/types';
import ConversationGroups from '@/components/browse/ConversationGroups';
import ConversationsHeader from '@/components/browse/ConversationsHeader';
import RepoPathPicker from '@/components/browse/RepoPathPicker';
import { confirm } from '@/lib/confirm';
import { ConversationStatus } from '@/lib/enum';
import {
  useAddReplyMutation,
  useConversationMessagesQuery,
  useConversationsQuery,
  useDeleteConversationMutation,
  useResolveConversationMutation,
  useRespondWithClaudeMutation,
} from '@/lib/queries/conversations';
import { getRecentRepos, saveRecentRepo } from '@/lib/recent-repos';
import { shortSha } from '@/lib/short-sha';

export default function ConversationsListPage() {
  const [repoPath, setRepoPath] = useState('');
  const [inputPath, setInputPath] = useState('');
  const [recentRepos, setRecentRepos] = useState<string[]>([]);
  const [filter, setFilter] = useState<ConversationStatus | 'all'>('all');
  const [expandedConversation, setExpandedConversation] = useState<string | null>(null);
  const [replyContent, setReplyContent] = useState('');
  const [claudeResponding, setClaudeResponding] = useState<Set<string>>(new Set());
  const [claudeError, setClaudeError] = useState<string | null>(null);

  // Load recent repos on mount
  useEffect(() => {
    setRecentRepos(getRecentRepos());
  }, []);

  const conversationsQuery = useConversationsQuery(repoPath, filter);
  const messagesQuery = useConversationMessagesQuery(expandedConversation);
  const addReplyMutation = useAddReplyMutation();
  const resolveConversationMutation = useResolveConversationMutation();
  const deleteConversationMutation = useDeleteConversationMutation();
  const respondMutation = useRespondWithClaudeMutation();

  const conversations = conversationsQuery.data?.conversations ?? [];
  const loading = conversationsQuery.isLoading;
  const error = conversationsQuery.error?.message ?? null;

  const conversationMessages = useMemo(() => {
    if (!expandedConversation || !messagesQuery.data) return {};
    return { [expandedConversation]: messagesQuery.data.messages } as Record<
      string,
      ConversationMessage[]
    >;
  }, [expandedConversation, messagesQuery.data]);

  const handleSetRepo = (path?: string) => {
    const newPath = path || inputPath.trim();
    if (newPath) {
      setRepoPath(newPath);
      saveRecentRepo(newPath);
      setRecentRepos(getRecentRepos());
    }
  };

  const resolveConversation = (uuid: string) => {
    resolveConversationMutation.mutate(uuid);
  };

  const deleteConversation = async (uuid: string) => {
    if (!(await confirm('Are you sure you want to delete this conversation?', { danger: true })))
      return;

    deleteConversationMutation.mutate(uuid);
  };

  const respondWithClaude = (conversationUuid: string, autoCommit: boolean = false) => {
    setClaudeResponding((prev) => new Set(prev).add(conversationUuid));
    setClaudeError(null);

    respondMutation.mutate(
      { conversationUuid, autoCommit },
      {
        onSuccess: (data) => {
          // Show commit info if changes were made
          if (data.hasChanges && !autoCommit) {
            setClaudeError(
              `Claude made changes. Use "Respond & Commit" to auto-commit, or commit manually.`,
            );
          } else if (data.commit?.success) {
            setClaudeError(
              `Changes committed: ${data.commit.commitHash && shortSha(data.commit.commitHash)}`,
            );
          }
        },
        onError: (e) => {
          setClaudeError(e.message);
        },
        onSettled: () => {
          setClaudeResponding((prev) => {
            const next = new Set(prev);
            next.delete(conversationUuid);
            return next;
          });
        },
      },
    );
  };

  const addReply = (conversationUuid: string, triggerClaude: boolean = true) => {
    if (!replyContent.trim()) return;

    addReplyMutation.mutate(
      { conversationUuid, content: replyContent },
      {
        onSuccess: () => {
          setReplyContent('');
          // Auto-trigger Claude to respond
          if (triggerClaude) {
            respondWithClaude(conversationUuid, false);
          }
        },
      },
    );
  };

  const toggleConversation = (uuid: string) => {
    setExpandedConversation((prev) => (prev === uuid ? null : uuid));
  };

  const groupedConversations = conversations.reduce(
    (acc, conv) => {
      const filePath = conv.file_path;
      if (!acc[filePath]) {
        acc[filePath] = [];
      }
      acc[filePath].push(conv);
      return acc;
    },
    {} as Record<string, Conversation[]>,
  );

  return (
    <main className="container conversations-list-page">
      {/* Repo Path Input */}
      {!repoPath && (
        <RepoPathPicker
          heading="All Conversations"
          description="Enter the path to a repository to view all conversations."
          submitLabel="View Conversations"
          inputPath={inputPath}
          onInputPathChange={setInputPath}
          onSubmit={handleSetRepo}
          recentRepos={recentRepos}
        />
      )}

      {repoPath && (
        <Stack gap={24}>
          <ConversationsHeader
            repoPath={repoPath}
            filter={filter}
            conversationsCount={conversations.length}
            onChangeRepo={() => {
              setRepoPath('');
              setInputPath('');
            }}
            onFilterChange={setFilter}
          />

          {loading && (
            <Center py={64} c="dimmed" role="status">
              <Group gap="xs">
                <Loader size="sm" />
                Loading conversations...
              </Group>
            </Center>
          )}
          {error && (
            <Alert color="red" icon={<AlertCircle size={16} />} my="md">
              {error}
            </Alert>
          )}

          {!loading && conversations.length === 0 && (
            <EmptyState
              py={64}
              icon={<MessageSquare size={48} strokeWidth={1} />}
              description="No conversations found"
            >
              <Anchor component={Link} href="/browse">
                Browse files to start a conversation
              </Anchor>
            </EmptyState>
          )}

          {!loading && Object.keys(groupedConversations).length > 0 && (
            <ConversationGroups
              groupedConversations={groupedConversations}
              repoPath={repoPath}
              expandedConversation={expandedConversation}
              conversationMessages={conversationMessages}
              replyContent={replyContent}
              claudeResponding={claudeResponding}
              claudeError={claudeError}
              onToggleConversation={toggleConversation}
              onReplyChange={setReplyContent}
              onAddReply={addReply}
              onRespondWithClaude={respondWithClaude}
              onResolveConversation={resolveConversation}
              onDeleteConversation={deleteConversation}
            />
          )}
        </Stack>
      )}
    </main>
  );
}
