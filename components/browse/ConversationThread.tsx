'use client';

import { Send } from 'lucide-react';

import type { ConversationMessage } from '@/app/browse/types';
import CommentComposer from '@/components/shared/CommentComposer';
import Spinner from '@/components/shared/ui/Spinner';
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
    <div className="conversation-thread">
      {messages?.map((msg) => (
        <div
          key={msg.uuid}
          className={`message ${msg.author_kind === AuthorKind.Agent ? 'message-claude' : 'message-user'}`}
        >
          <span className="message-author">{msg.author}</span>
          <span className="message-content">{msg.content}</span>
          <span className="message-time">{formatDateTime(msg.created_at)}</span>
        </div>
      ))}
      {claudeResponding && (
        <div className="claude-thinking">
          <Spinner />
          <span>Claude is thinking...</span>
        </div>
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
    </div>
  );
}
