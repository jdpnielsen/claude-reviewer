'use client';

import { EmptyState } from '@mantine/core';
import { MessageSquare } from 'lucide-react';
import { useState } from 'react';

import ThreadRow from './ThreadRow';
import type { Comment, CommentWithReplies, CommitInfo } from '@/app/prs/[id]/types';

interface ConversationTabProps {
  prId: string;
  comments: CommentWithReplies[];
  commits: CommitInfo[];
  onJumpToComment: (comment: Comment) => void;
}

function byCreatedAtAsc(a: CommentWithReplies, b: CommentWithReplies) {
  return a.comment.created_at.localeCompare(b.comment.created_at);
}

export default function ConversationTab({
  prId,
  comments,
  commits,
  onJumpToComment,
}: ConversationTabProps) {
  // Threads explicitly toggled away from their default state (expanded if
  // unresolved, collapsed if resolved). Local to this tab - nothing else
  // needs to read it.
  const [toggledThreads, setToggledThreads] = useState<Set<string>>(new Set());

  const isThreadExpanded = (comment: Comment) =>
    comment.resolved ? toggledThreads.has(comment.uuid) : !toggledThreads.has(comment.uuid);

  const toggleThread = (uuid: string) => {
    setToggledThreads((prev) => {
      const next = new Set(prev);
      if (next.has(uuid)) {
        next.delete(uuid);
      } else {
        next.add(uuid);
      }
      return next;
    });
  };

  const unresolved = comments.filter((c) => !c.comment.resolved).sort(byCreatedAtAsc);
  const resolved = comments.filter((c) => c.comment.resolved).sort(byCreatedAtAsc);

  if (comments.length === 0) {
    return (
      <div className="conversation-tab">
        <EmptyState
          py={64}
          icon={<MessageSquare size={48} strokeWidth={1} />}
          description="No comments on this PR yet."
        />
      </div>
    );
  }

  return (
    <div className="conversation-tab">
      {unresolved.length > 0 && (
        <div className="thread-group">
          <h3 className="thread-group-heading">Unresolved ({unresolved.length})</h3>
          {unresolved.map((item) => (
            <ThreadRow
              key={item.comment.uuid}
              prId={prId}
              item={item}
              commits={commits}
              isExpanded={isThreadExpanded(item.comment)}
              onToggle={() => toggleThread(item.comment.uuid)}
              onJumpToComment={onJumpToComment}
            />
          ))}
        </div>
      )}

      {resolved.length > 0 && (
        <div className="thread-group">
          <h3 className="thread-group-heading">Resolved ({resolved.length})</h3>
          {resolved.map((item) => (
            <ThreadRow
              key={item.comment.uuid}
              prId={prId}
              item={item}
              commits={commits}
              isExpanded={isThreadExpanded(item.comment)}
              onToggle={() => toggleThread(item.comment.uuid)}
              onJumpToComment={onJumpToComment}
            />
          ))}
        </div>
      )}
    </div>
  );
}
