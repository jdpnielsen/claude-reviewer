'use client';

import { Loader } from '@mantine/core';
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

import type { Conversation, ConversationMessage } from '@/app/browse/types';
import ConversationThread from '@/components/browse/ConversationThread';
import DisclosureRow from '@/components/shared/ui/DisclosureRow';
import { ConversationStatus } from '@/lib/enum';
import { formatDateTime } from '@/lib/format';

function getStatusIcon(conv: Conversation) {
  if (conv.status === ConversationStatus.Resolved) {
    return <CheckCircle size={14} className="status-icon resolved" />;
  }
  if (conv.status === ConversationStatus.Orphaned || !conv.file_exists) {
    return <AlertCircle size={14} className="status-icon orphaned" />;
  }
  return <Clock size={14} className="status-icon active" />;
}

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
    <div className={`conversation-item ${conv.status} ${isExpanded ? 'expanded' : ''}`}>
      <DisclosureRow className="conversation-summary" expanded={isExpanded} onToggle={onToggle}>
        <div className="summary-left">
          {getStatusIcon(conv)}
          <span className="line-number">Line {conv.current_line_number || conv.line_number}</span>
          {conv.current_line_number && conv.current_line_number !== conv.line_number && (
            <span className="line-moved">(was {conv.line_number})</span>
          )}
        </div>
        <div className="summary-right">
          <span className="message-count">
            <MessageSquare size={12} />
            {conv.message_count || 0}
          </span>
          <span className="date">{formatDateTime(conv.created_at)}</span>
        </div>
      </DisclosureRow>

      {conv.latest_message && !isExpanded && (
        <div className="conversation-preview">
          <span className="preview-author">{conv.latest_message.author}:</span>
          <span className="preview-content">{conv.latest_message.content}</span>
        </div>
      )}

      {isExpanded && (
        <div className="conversation-messages">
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
          {claudeError && <div className="claude-status-message">{claudeError}</div>}
          <div className="conversation-actions">
            {conv.status !== ConversationStatus.Resolved && conv.file_exists && (
              <>
                <button
                  className="claude-respond-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRespondWithClaude(conv.uuid, false);
                  }}
                  disabled={claudeResponding}
                >
                  {claudeResponding ? <Loader size={14} /> : <Bot size={14} />}
                  {claudeResponding ? 'Thinking...' : 'Ask Claude'}
                </button>
                <button
                  className="claude-respond-commit-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRespondWithClaude(conv.uuid, true);
                  }}
                  disabled={claudeResponding}
                >
                  {claudeResponding ? <Loader size={14} /> : <GitCommit size={14} />}
                  Ask & Commit
                </button>
              </>
            )}
            {conv.status !== ConversationStatus.Resolved && (
              <button
                className="resolve-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onResolveConversation(conv.uuid);
                }}
              >
                <CheckCircle size={14} />
                Resolve
              </button>
            )}
            <button
              className="delete-btn"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteConversation(conv.uuid);
              }}
            >
              <Trash2 size={14} />
              Delete
            </button>
            {conv.file_exists && (
              <Link
                href={`/browse?repo=${encodeURIComponent(repoPath)}&file=${encodeURIComponent(conv.file_path)}&line=${conv.current_line_number || conv.line_number}`}
                className="view-file-btn"
                onClick={(e) => e.stopPropagation()}
              >
                <File size={14} />
                View in File
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
