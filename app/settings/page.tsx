'use client';

import { Alert, Center, Container, Group, Loader, Stack, Table, Title } from '@mantine/core';
import { useState } from 'react';

import AddAuthorForm from '@/components/settings/AddAuthorForm';
import AuthorRow from '@/components/settings/AuthorRow';
import ColorSchemeSetting from '@/components/settings/ColorSchemeSetting';
import CommentsSetting from '@/components/settings/CommentsSetting';
import { useAuthorsQuery } from '@/lib/queries/authors';

export default function SettingsPage() {
  const { data, isLoading, error } = useAuthorsQuery();
  const authors = data?.authors ?? [];
  const gitSuggestion = data?.gitSuggestion ?? null;
  const [editingId, setEditingId] = useState<number | null>(null);

  if (isLoading)
    return (
      <Container size={900} my="xl">
        <Center py={64} c="dimmed" role="status">
          <Group gap="xs">
            <Loader size="sm" />
            Loading...
          </Group>
        </Center>
      </Container>
    );

  return (
    <Container size={900} my="xl">
      <Title order={1}>Settings</Title>
      <Stack gap="md" component="section" mt="xl">
        <Title order={2} size="h3">
          Authors
        </Title>
        {error && (
          <Alert color="red" variant="light">
            {error.message}
          </Alert>
        )}
        <Table verticalSpacing="xs">
          <Table.Thead>
            <Table.Tr c="dimmed">
              <Table.Th>Kind</Table.Th>
              <Table.Th>Name</Table.Th>
              <Table.Th>Email</Table.Th>
              <Table.Th>Default</Table.Th>
              <Table.Th aria-label="Actions"></Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {authors.map((author) => (
              <AuthorRow
                key={author.id}
                author={author}
                gitSuggestion={gitSuggestion}
                isEditing={editingId === author.id}
                onEdit={() => setEditingId(author.id)}
                onDoneEditing={() => setEditingId(null)}
              />
            ))}
          </Table.Tbody>
        </Table>
        <AddAuthorForm />
      </Stack>
      <ColorSchemeSetting />
      <CommentsSetting />
    </Container>
  );
}
