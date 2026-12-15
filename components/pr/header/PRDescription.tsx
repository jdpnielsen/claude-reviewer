'use client';

import { Box, Button, Group } from '@mantine/core';
import { Pencil } from 'lucide-react';
import { useState } from 'react';

import CollapsibleDescription from './CollapsibleDescription';
import MarkdownEditor from '@/components/shared/markdown/MarkdownEditor';

// The PR description in the header: rendered (and clamped) by default, with an
// Edit button that swaps in a markdown editor. A PR without one gets an "Add
// description" button in the same spot, so there's always a way in.
export default function PRDescription({
  description,
  onSave,
}: {
  description: string;
  onSave: (description: string) => Promise<unknown>;
}) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <Box mt="md">
        <MarkdownEditor
          initialValue={description}
          subject="the description"
          onSave={async (value) => {
            await onSave(value);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      </Box>
    );
  }

  return (
    // The description and its Edit button side by side; with no description
    // the button ("Add description") stands alone on the left.
    <Group align="flex-start" gap="sm" wrap="nowrap">
      {description && (
        <Box flex={1} miw={0}>
          <CollapsibleDescription description={description} />
        </Box>
      )}
      <Button
        size="compact-xs"
        variant="default"
        c="dimmed"
        mt="md"
        style={{ flexShrink: 0 }}
        onClick={() => setEditing(true)}
        title={description ? 'Edit the description' : 'Add a description'}
        leftSection={<Pencil size={12} />}
      >
        {description ? 'Edit' : 'Add description'}
      </Button>
    </Group>
  );
}
