'use client';

import { Badge, Button, Group, SegmentedControl, Text, Title } from '@mantine/core';

import { ConversationStatus } from '@/lib/enum';

interface ConversationsHeaderProps {
  repoPath: string;
  filter: ConversationStatus | 'all';
  conversationsCount: number;
  onChangeRepo: () => void;
  onFilterChange: (filter: ConversationStatus | 'all') => void;
}

const FILTERS = ['all', ...Object.values(ConversationStatus)] as const;

export default function ConversationsHeader({
  repoPath,
  filter,
  conversationsCount,
  onChangeRepo,
  onFilterChange,
}: ConversationsHeaderProps) {
  return (
    <Group justify="space-between" gap="md">
      <Group gap="md">
        <Title order={1} fz="1.5rem">
          Conversations
        </Title>
        <Text fz="sm" c="dimmed">
          {repoPath.split('/').pop()}
        </Text>
        <Button size="compact-xs" variant="default" c="dimmed" onClick={onChangeRepo}>
          Change
        </Button>
      </Group>
      <SegmentedControl
        aria-label="Filter conversations"
        value={filter}
        onChange={(value) => onFilterChange(value as ConversationStatus | 'all')}
        data={FILTERS.map((f) => ({
          value: f,
          label: (
            <Group gap={6} wrap="nowrap" justify="center">
              {f.charAt(0).toUpperCase() + f.slice(1)}
              {f === 'all' && conversationsCount > 0 && (
                <Badge size="xs" variant="default" radius="xl">
                  {conversationsCount}
                </Badge>
              )}
            </Group>
          ),
        }))}
      />
    </Group>
  );
}
