'use client';

import { Button, Container, Group, Stack, Text, TextInput, Title } from '@mantine/core';

interface RepoPathPickerProps {
  heading: string;
  description: string;
  submitLabel: string;
  inputPath: string;
  onInputPathChange: (value: string) => void;
  onSubmit: (path?: string) => void;
  recentRepos: string[];
}

// Shown when no repository path has been chosen yet: a path input plus a
// shortcut list of recently-browsed repos. Shared by /browse and
// /browse/conversations, which only differ in heading/description/button text.
export default function RepoPathPicker({
  heading,
  description,
  submitLabel,
  inputPath,
  onInputPathChange,
  onSubmit,
  recentRepos,
}: RepoPathPickerProps) {
  return (
    <Container size={600} my={64} ta="center">
      <Title order={1} mb="xs">
        {heading}
      </Title>
      <Text c="dimmed" mb="xl">
        {description}
      </Text>
      <Group gap="xs" wrap="nowrap">
        <TextInput
          flex={1}
          size="md"
          placeholder="/path/to/your/repo"
          aria-label="Repository path"
          value={inputPath}
          onChange={(e) => onInputPathChange(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && onSubmit()}
        />
        <Button size="md" color="green" onClick={() => onSubmit()}>
          {submitLabel}
        </Button>
      </Group>
      {recentRepos.length > 0 && (
        <Stack gap="xs" mt="xl" ta="left">
          <Text fz="sm" c="dimmed">
            Recent repositories:
          </Text>
          {recentRepos.map((path) => (
            <Button
              key={path}
              variant="default"
              size="md"
              h="auto"
              py="sm"
              justify="flex-start"
              onClick={() => onSubmit(path)}
              styles={{ label: { flexDirection: 'column', alignItems: 'flex-start', gap: 4 } }}
            >
              {path.split('/').pop()}
              <Text span ff="monospace" fz="xs" fw={400} c="dimmed">
                {path}
              </Text>
            </Button>
          ))}
        </Stack>
      )}
    </Container>
  );
}
