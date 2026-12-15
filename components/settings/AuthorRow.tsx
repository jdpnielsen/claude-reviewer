import { ActionIcon, Badge, Button, Group, Table, Text, TextInput } from '@mantine/core';
import { Pencil, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { confirm } from '@/lib/confirm';
import { AuthorKind } from '@/lib/enum';
import {
  useDeleteAuthorMutation,
  useMakeDefaultAuthorMutation,
  useUpdateAuthorMutation,
  type Author,
  type GitSuggestion,
} from '@/lib/queries/authors';

interface AuthorRowProps {
  author: Author;
  gitSuggestion: GitSuggestion | null;
  isEditing: boolean;
  onEdit: () => void;
  onDoneEditing: () => void;
}

// One row of the authors table on the settings page. Only one row is edited
// at a time, so the page passes which one in isEditing.
export default function AuthorRow({
  author,
  gitSuggestion,
  isEditing,
  onEdit,
  onDoneEditing,
}: AuthorRowProps) {
  const updateAuthor = useUpdateAuthorMutation();
  const deleteAuthorMutation = useDeleteAuthorMutation();
  const makeDefaultMutation = useMakeDefaultAuthorMutation();

  const [editName, setEditName] = useState(author.name);
  const [editEmail, setEditEmail] = useState(author.email || '');

  const isDefault =
    author.kind === AuthorKind.Human ? author.isDefaultHuman : author.isDefaultAgent;
  // Offer the git config identity for the default human when it differs.
  const showGitHint =
    isDefault &&
    author.kind === AuthorKind.Human &&
    gitSuggestion &&
    (gitSuggestion.name !== author.name || (gitSuggestion.email || null) !== author.email);

  const startEdit = () => {
    setEditName(author.name);
    setEditEmail(author.email || '');
    onEdit();
  };

  const applyGitSuggestion = () => {
    if (!gitSuggestion) return;
    setEditName(gitSuggestion.name || '');
    setEditEmail(gitSuggestion.email || '');
  };

  const saveEdit = () => {
    updateAuthor.mutate(
      { id: author.id, name: editName.trim(), email: editEmail.trim() || null },
      {
        onSuccess: onDoneEditing,
        onError: (e) => alert(e.message),
      },
    );
  };

  const deleteAuthor = async () => {
    if (!(await confirm('Delete this author?'))) return;
    deleteAuthorMutation.mutate(author.id, { onError: (e) => alert(e.message) });
  };

  const makeDefault = () => {
    makeDefaultMutation.mutate(author.id, { onError: (e) => alert(e.message) });
  };

  return (
    <Table.Tr>
      <Table.Td>{author.kind}</Table.Td>
      <Table.Td>
        {isEditing ? (
          <TextInput
            size="xs"
            aria-label="Name"
            value={editName}
            onChange={(e) => setEditName(e.currentTarget.value)}
          />
        ) : (
          author.name
        )}
      </Table.Td>
      <Table.Td>
        {isEditing ? (
          <TextInput
            size="xs"
            aria-label="Email"
            value={editEmail}
            onChange={(e) => setEditEmail(e.currentTarget.value)}
          />
        ) : (
          author.email || (
            <Text span inherit c="dimmed">
              -
            </Text>
          )
        )}
      </Table.Td>
      <Table.Td>
        {isDefault && (
          <Badge size="sm" variant="light" color="green" radius="xl" tt="none" miw="max-content">
            default
          </Badge>
        )}
      </Table.Td>
      <Table.Td>
        <Group gap={6} wrap="nowrap" justify="flex-end">
          {isEditing ? (
            <>
              {showGitHint && (
                <Button size="compact-xs" variant="outline" onClick={applyGitSuggestion}>
                  git config says &quot;{gitSuggestion?.name}&quot; - use this?
                </Button>
              )}
              <Button size="compact-sm" onClick={saveEdit} loading={updateAuthor.isPending}>
                Save
              </Button>
              <Button size="compact-sm" variant="default" onClick={onDoneEditing}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <ActionIcon variant="default" onClick={startEdit} title="Edit" aria-label="Edit">
                <Pencil size={14} />
              </ActionIcon>
              {!isDefault && (
                <ActionIcon
                  variant="default"
                  onClick={makeDefault}
                  title="Make default"
                  aria-label="Make default"
                >
                  <Star size={14} />
                </ActionIcon>
              )}
              <ActionIcon
                variant="default"
                c="var(--gh-danger-fg)"
                onClick={deleteAuthor}
                title="Delete"
                aria-label="Delete"
              >
                <Trash2 size={14} />
              </ActionIcon>
            </>
          )}
        </Group>
      </Table.Td>
    </Table.Tr>
  );
}
