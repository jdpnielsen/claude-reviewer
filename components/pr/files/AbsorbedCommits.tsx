import { Box, Code, Group, Stack, Text } from '@mantine/core';

import type { AbsorbedCommit } from '@/lib/git';

// For a commit in the autosquash preview: the fixup!/squash!/amend! commits
// folded into it. Renders nothing when there are none.
export default function AbsorbedCommits({
  absorbed,
  messageNeedsEdit,
}: {
  absorbed: AbsorbedCommit[];
  // Whether git would stop here to have the message edited.
  messageNeedsEdit: boolean;
}) {
  if (absorbed.length === 0) return null;
  return (
    <Box c="dimmed" fz="xs" mb="xs">
      Folds in:
      <Stack component="ul" gap={2} mt={4} mb={0} pl="lg">
        {absorbed.map((a) => (
          <Group component="li" key={a.sha} gap="xs" wrap="nowrap">
            <Code fz="xs">{a.kind}</Code>
            <Text span inherit ff="monospace">
              {a.shortSha}
            </Text>
            <Text span inherit>
              {a.message}
            </Text>
          </Group>
        ))}
      </Stack>
      {messageNeedsEdit && (
        <Text inherit mt={4}>
          A squash! is folded in, so git would stop here for the message to be edited - it&apos;s
          shown as it would be saved unchanged.
        </Text>
      )}
    </Box>
  );
}
