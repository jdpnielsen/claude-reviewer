import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import ConversationItem from './ConversationItem';
import type { Conversation, ConversationMessage } from '@/app/browse/conversations/types';
import { AuthorKind, ConversationStatus } from '@/lib/enum';

const REPO = '/Users/dev/projects/shop';

const messages: ConversationMessage[] = [
  {
    uuid: 'msg-1',
    author: 'dev',
    author_kind: AuthorKind.Human,
    content: 'Should this round half-up or use banker’s rounding?',
    created_at: '2026-12-11T10:02:00Z',
  },
  {
    uuid: 'msg-2',
    author: 'Claude',
    author_kind: AuthorKind.Agent,
    content:
      'It uses Math.round, so half-up for positive totals. Banker’s rounding would need a helper; I can add one if you prefer.',
    created_at: '2026-12-11T10:04:00Z',
  },
];

const conversation: Conversation = {
  id: 1,
  uuid: 'conv-1',
  repo_path: REPO,
  file_path: 'src/orders/total.ts',
  line_number: 14,
  current_line_number: 17,
  status: ConversationStatus.Active,
  file_exists: true,
  created_at: '2026-12-11T10:02:00Z',
  updated_at: '2026-12-11T10:04:00Z',
  message_count: messages.length,
  latest_message: messages[1],
};

const meta = {
  component: ConversationItem,
  args: {
    conv: conversation,
    repoPath: REPO,
    isExpanded: false,
    messages,
    replyContent: '',
    claudeResponding: null,
    claudeError: null,
    onToggle: fn(),
    onReplyChange: fn(),
    onAddReply: fn(),
    onRespondWithClaude: fn(),
    onResolveConversation: fn(),
    onDeleteConversation: fn(),
  },
} satisfies Meta<typeof ConversationItem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Collapsed: Story = {};

export const Expanded: Story = {
  args: { isExpanded: true, replyContent: 'Half-up is fine here.' },
};

export const ClaudeResponding: Story = {
  args: { isExpanded: true, claudeResponding: conversation.uuid },
};

export const ClaudeError: Story = {
  args: { isExpanded: true, claudeError: 'Claude failed to respond: exited with code 1' },
};

export const Resolved: Story = {
  args: {
    isExpanded: true,
    conv: { ...conversation, status: ConversationStatus.Resolved },
  },
};

export const Orphaned: Story = {
  args: {
    isExpanded: true,
    conv: {
      ...conversation,
      status: ConversationStatus.Orphaned,
      file_exists: false,
      current_line_number: null,
    },
  },
};

export const Interactive: Story = {
  render: function Render(args) {
    const [expanded, setExpanded] = useState(false);
    const [reply, setReply] = useState('');
    return (
      <ConversationItem
        {...args}
        isExpanded={expanded}
        onToggle={() => setExpanded((e) => !e)}
        replyContent={reply}
        onReplyChange={setReply}
      />
    );
  },
};
