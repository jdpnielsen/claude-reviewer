'use client';

import { Center, Group, Loader, Stack, Title } from '@mantine/core';
import { GitPullRequest } from 'lucide-react';
import { useState } from 'react';

import PRCard from '@/components/pr-list/PRCard';
import PRListEmpty from '@/components/pr-list/PRListEmpty';
import PRStatusFilter from '@/components/pr-list/PRStatusFilter';
import { usePRsQuery } from '@/lib/queries/prs';
import { groupStacks } from '@/lib/stack-grouping';

export default function Home() {
  const [statusFilter, setStatusFilter] = useState<string>('default');
  const { data, isLoading } = usePRsQuery(statusFilter);
  const prs = data?.prs ?? [];

  return (
    <main className="container">
      <Group justify="space-between" mb="lg">
        <Title order={1} fz={24} display="flex" style={{ alignItems: 'center', gap: 12 }}>
          <GitPullRequest size={28} />
          Pull Requests
        </Title>
        <PRStatusFilter value={statusFilter} onChange={setStatusFilter} />
      </Group>

      {isLoading ? (
        <Center py={64} c="dimmed" role="status">
          <Group gap="xs">
            <Loader size="sm" />
            Loading pull requests...
          </Group>
        </Center>
      ) : prs.length === 0 ? (
        <PRListEmpty />
      ) : (
        <Stack gap={1} bg="var(--gh-border)" style={{ borderRadius: 8, overflow: 'hidden' }}>
          {groupStacks(prs).map((row) => (
            <PRCard key={row.pr.uuid} {...row} />
          ))}
        </Stack>
      )}
    </main>
  );
}
