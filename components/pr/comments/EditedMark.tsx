import { Text } from '@mantine/core';

// Marks text changed after it was posted - in the web UI, or by an agent's
// `claude-reviewer edit` - so a reviewer who already read it can tell.
// SQLite's CURRENT_TIMESTAMP is UTC without a zone.
export default function EditedMark({ at }: { at: string }) {
  return (
    <Text span size="xs" c="dimmed" title={`Edited ${at} UTC`}>
      (edited)
    </Text>
  );
}
