import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import ConversationThread from './ConversationThread';
import type { ConversationMessage } from '@/app/browse/types';
import { AuthorKind } from '@/lib/enum';

const messages: ConversationMessage[] = [
  {
    uuid: 'msg-1',
    author: 'dev',
    author_kind: AuthorKind.Human,
    content: 'Use a custom error class here.',
    created_at: '2026-12-11T10:02:00Z',
  },
  {
    uuid: 'msg-2',
    author: 'Claude',
    author_kind: AuthorKind.Agent,
    content: 'Added NegativeQuantityError in src/orders/errors.ts and threw it here.',
    created_at: '2026-12-11T10:04:00Z',
  },
];

const meta = {
  component: ConversationThread,
  args: {
    messages,
    claudeResponding: false,
    reply: { value: '', onChange: fn(), onSubmit: fn() },
  },
  decorators: [
    (Story) => (
      <div className="conversation-messages">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ConversationThread>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const ClaudeResponding: Story = {
  args: { messages: messages.slice(0, 1), claudeResponding: true },
};

export const Resolved: Story = {
  args: { reply: undefined },
};

export const Loading: Story = {
  args: { messages: undefined },
};

// Keeps the reply text in state so typing updates the textarea.
export const Interactive: Story = {
  render: function Render(args) {
    const [value, setValue] = useState('');
    return <ConversationThread {...args} reply={{ value, onChange: setValue, onSubmit: fn() }} />;
  },
};
