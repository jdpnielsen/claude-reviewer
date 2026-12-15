import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ComponentProps } from 'react';
import { fn } from 'storybook/test';

import FileViewer from './FileViewer';
import type { ConversationSummary, ConversationMessage } from '@/app/browse/types';
import { AuthorKind, ConversationStatus } from '@/lib/enum';

const fileContent = [
  "import type { LineItem } from './types';",
  '',
  'export function orderTotal(items: LineItem[], discountPercent = 0): number {',
  '  const subtotal = items.reduce((sum, item) => {',
  "    if (item.quantity < 0) throw new Error('Negative quantity');",
  '    return sum + item.priceCents * item.quantity;',
  '  }, 0);',
  '  const discounted = subtotal * (1 - discountPercent / 100);',
  '  return Math.round(discounted);',
  '}',
];

const activeConversation: ConversationSummary = {
  uuid: 'conv-active',
  line_number: 8,
  current_line_number: 8,
  status: ConversationStatus.Active,
  message_count: 2,
  latest_message: null,
};

const orphanedConversation: ConversationSummary = {
  uuid: 'conv-orphaned',
  line_number: 5,
  current_line_number: null,
  status: ConversationStatus.Orphaned,
  message_count: 1,
  latest_message: null,
};

const conversationMessages: Record<string, ConversationMessage[]> = {
  'conv-active': [
    {
      uuid: 'm1',
      author: 'dev',
      author_kind: AuthorKind.Human,
      content: 'Should discounts above 100% be rejected?',
      created_at: '2026-12-11T10:00:00Z',
    },
    {
      uuid: 'm2',
      author: 'Claude',
      author_kind: AuthorKind.Agent,
      content: 'Yes - I will clamp discountPercent to 0..100 and add a test.',
      created_at: '2026-12-11T10:02:00Z',
    },
  ],
  'conv-orphaned': [
    {
      uuid: 'm3',
      author: 'dev',
      author_kind: AuthorKind.Human,
      content: 'Use a custom error class here.',
      created_at: '2026-12-10T16:00:00Z',
    },
  ],
};

const conversations = [activeConversation, orphanedConversation];
type GetLineConversations = ComponentProps<typeof FileViewer>['getLineConversations'];

const noConversations: GetLineConversations = () => [];
const byLine: GetLineConversations = (lineNumber) =>
  conversations.filter((c) => (c.current_line_number || c.line_number) === lineNumber);

const meta = {
  component: FileViewer,
  args: {
    selectedFile: 'src/orders/total.ts',
    fileContent,
    loading: false,
    error: null,
    getLineConversations: noConversations,
    conversationMessages,
    claudeResponding: new Set(),
    commentingAt: null,
    newComment: '',
    onLineClick: fn(),
    onNewCommentChange: fn(),
    onCancelComment: fn(),
    onAddComment: fn(),
    onResolveConversation: fn(),
    replyContent: '',
    onReplyChange: fn(),
    onAddReply: fn(),
  },
} satisfies Meta<typeof FileViewer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SelectedFile: Story = {};

export const WithConversations: Story = {
  args: { getLineConversations: byLine },
};

export const ClaudeThinking: Story = {
  args: { getLineConversations: byLine, claudeResponding: new Set(['conv-active']) },
};

export const Commenting: Story = {
  args: { commentingAt: 3, newComment: 'Name the default discount as a constant?' },
};

export const NoFileSelected: Story = {
  args: { selectedFile: null, fileContent: [] },
};

export const Loading: Story = {
  args: { selectedFile: null, fileContent: [], loading: true },
};

export const LoadError: Story = {
  args: { fileContent: [], error: 'Failed to read file: ENOENT src/orders/total.ts' },
};
