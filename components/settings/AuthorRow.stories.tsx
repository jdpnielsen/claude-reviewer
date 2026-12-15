import { Container, Table } from '@mantine/core';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import AuthorRow from './AuthorRow';
import { AuthorKind } from '@/lib/enum';
import type { Author } from '@/lib/queries/authors';

const human: Author = {
  id: 1,
  kind: AuthorKind.Human,
  name: 'Sam Reviewer',
  email: 'sam@example.com',
  isDefaultHuman: true,
  isDefaultAgent: false,
};

const agent: Author = {
  id: 2,
  kind: AuthorKind.Agent,
  name: 'Claude',
  email: null,
  isDefaultHuman: false,
  isDefaultAgent: false,
};

const meta = {
  component: AuthorRow,
  decorators: [
    (Story) => (
      <Container size={900} my="xl">
        <Table verticalSpacing="xs">
          <Table.Tbody>
            <Story />
          </Table.Tbody>
        </Table>
      </Container>
    ),
  ],
  args: {
    author: human,
    gitSuggestion: null,
    isEditing: false,
    onEdit: fn(),
    onDoneEditing: fn(),
  },
  render: function Render(args) {
    const [isEditing, setIsEditing] = useState(args.isEditing);
    return (
      <AuthorRow
        {...args}
        isEditing={isEditing}
        onEdit={() => {
          setIsEditing(true);
          args.onEdit();
        }}
        onDoneEditing={() => {
          setIsEditing(false);
          args.onDoneEditing();
        }}
      />
    );
  },
} satisfies Meta<typeof AuthorRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DefaultHuman: Story = {};

export const AgentWithoutEmail: Story = { args: { author: agent } };

export const Editing: Story = { args: { isEditing: true } };

// The default human's name differs from git config, so editing offers it.
export const EditingWithGitHint: Story = {
  args: {
    isEditing: true,
    gitSuggestion: { name: 'Samantha Reviewer', email: 'samantha@example.com' },
  },
};
