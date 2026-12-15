import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import ConversationGroups from './ConversationGroups';
import type { Conversation, ConversationMessage } from '@/app/browse/conversations/types';
import { AuthorKind, ConversationStatus } from '@/lib/enum';

const REPO = '/Users/dev/projects/shop';

function makeMessage(
  uuid: string,
  author_kind: AuthorKind,
  content: string,
  created_at: string,
): ConversationMessage {
  return {
    uuid,
    author: author_kind === AuthorKind.Agent ? 'Claude' : 'dev',
    author_kind,
    content,
    created_at,
  };
}

function makeConversation(
  overrides: Partial<Conversation> & Pick<Conversation, 'uuid' | 'file_path'>,
): Conversation {
  return {
    id: 1,
    repo_path: REPO,
    line_number: 10,
    current_line_number: null,
    status: ConversationStatus.Active,
    file_exists: true,
    created_at: '2026-12-11T10:00:00Z',
    updated_at: '2026-12-11T10:00:00Z',
    message_count: 1,
    latest_message: null,
    ...overrides,
  };
}

const conversationMessages: Record<string, ConversationMessage[]> = {
  'conv-total-1': [
    makeMessage('m1', AuthorKind.Human, 'Why is this a float?', '2026-12-11T10:00:00Z'),
    makeMessage(
      'm2',
      AuthorKind.Agent,
      'Left over from the first draft. Switching to integer cents.',
      '2026-12-11T10:03:00Z',
    ),
  ],
  'conv-total-2': [
    makeMessage('m3', AuthorKind.Human, 'Missing a test for 0 items.', '2026-12-11T11:00:00Z'),
  ],
  'conv-readme': [
    makeMessage('m4', AuthorKind.Human, 'Document the discount rules.', '2026-12-12T09:00:00Z'),
  ],
};

const groupedConversations: Record<string, Conversation[]> = {
  'src/orders/total.ts': [
    makeConversation({
      uuid: 'conv-total-1',
      file_path: 'src/orders/total.ts',
      line_number: 12,
      current_line_number: 14,
      message_count: 2,
      latest_message: conversationMessages['conv-total-1'][1],
    }),
    makeConversation({
      uuid: 'conv-total-2',
      file_path: 'src/orders/total.ts',
      line_number: 30,
      status: ConversationStatus.Resolved,
      latest_message: conversationMessages['conv-total-2'][0],
    }),
  ],
  'README.md': [
    makeConversation({
      uuid: 'conv-readme',
      file_path: 'README.md',
      line_number: 5,
      latest_message: conversationMessages['conv-readme'][0],
    }),
  ],
};

const meta = {
  component: ConversationGroups,
  args: {
    groupedConversations,
    repoPath: REPO,
    expandedConversation: null,
    conversationMessages,
    replyContent: '',
    claudeResponding: null,
    claudeError: null,
    onToggleConversation: fn(),
    onReplyChange: fn(),
    onAddReply: fn(),
    onRespondWithClaude: fn(),
    onResolveConversation: fn(),
    onDeleteConversation: fn(),
  },
} satisfies Meta<typeof ConversationGroups>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Collapsed: Story = {};

export const OneExpanded: Story = {
  args: { expandedConversation: 'conv-total-1' },
};

export const Interactive: Story = {
  render: function Render(args) {
    const [expanded, setExpanded] = useState<string | null>(null);
    const [reply, setReply] = useState('');
    return (
      <ConversationGroups
        {...args}
        expandedConversation={expanded}
        onToggleConversation={(uuid) => setExpanded((e) => (e === uuid ? null : uuid))}
        replyContent={reply}
        onReplyChange={setReply}
      />
    );
  },
};
