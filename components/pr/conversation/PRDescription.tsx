'use client';

import { Box, Button, Group, Paper, Text } from '@mantine/core';
import { Pencil } from 'lucide-react';
import { useState } from 'react';

import CollapsibleDescription from './CollapsibleDescription';
import MarkdownContent from '@/components/shared/markdown/MarkdownContent';
import MarkdownEditor from '@/components/shared/markdown/MarkdownEditor';

// The PR description at the top of the Conversation tab, with an Edit button
// in its title bar that swaps in a markdown editor. A PR without one gets an
// "Add description" button in the same spot.
export default function PRDescription({
  description,
  clamp = false,
  onSave,
}: {
  description: string;
  // Show the opening lines behind a "Show more" toggle (see
  // CollapsibleDescription) instead of the whole description.
  clamp?: boolean;
  onSave: (description: string) => Promise<unknown>;
}) {
  const [editing, setEditing] = useState(false);

  return (
    <Paper
      component="section"
      aria-label="Description"
      withBorder
      radius="md"
      style={{ overflow: 'hidden' }}
    >
      <Group
        justify="space-between"
        px="md"
        py="xs"
        bg="var(--gh-canvas-subtle)"
        style={{ borderBottom: '1px solid var(--gh-border)' }}
      >
        <Text size="sm" fw={600}>
          Description
        </Text>
        {!editing && (
          <Button
            size="compact-xs"
            variant="default"
            c="dimmed"
            onClick={() => setEditing(true)}
            title={description ? 'Edit the description' : 'Add a description'}
            leftSection={<Pencil size={12} />}
          >
            {description ? 'Edit' : 'Add description'}
          </Button>
        )}
      </Group>
      <Box p="md">
        {editing ? (
          <MarkdownEditor
            initialValue={description}
            subject="the description"
            onSave={async (value) => {
              await onSave(value);
              setEditing(false);
            }}
            onCancel={() => setEditing(false)}
          />
        ) : description && clamp ? (
          <CollapsibleDescription description={description} />
        ) : description ? (
          <MarkdownContent githubRefs>{description}</MarkdownContent>
        ) : (
          <Text size="sm" c="dimmed" fs="italic">
            No description provided.
          </Text>
        )}
      </Box>
    </Paper>
  );
}
