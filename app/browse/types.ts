import { AuthorKind, ConversationStatus } from '@/lib/enum';

export interface TreeNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  children?: TreeNode[];
  conversationCount?: number;
}

export interface ConversationMessage {
  uuid: string;
  author: string;
  author_kind: AuthorKind;
  content: string;
  created_at: string;
}

// A repo conversation as the database stores it, without its messages.
export interface ConversationRecord {
  id: number;
  uuid: string;
  repo_path: string;
  file_path: string;
  line_number: number;
  current_line_number: number | null;
  status: ConversationStatus;
  file_exists: boolean;
  created_at: string;
  updated_at: string;
}

// The fields of a conversation that /api/browse/file lists for the open file.
export interface ConversationSummary extends Pick<
  ConversationRecord,
  'uuid' | 'line_number' | 'current_line_number' | 'status'
> {
  message_count: number;
  latest_message: ConversationMessage | null;
}

// A conversation in the /browse/conversations list.
export type Conversation = ConversationRecord & ConversationSummary;

export interface ConversationWithMessages {
  conversation: ConversationRecord;
  messages: ConversationMessage[];
}
