'use client';

import { Center, Group, Loader, Stack, Title } from '@mantine/core';
import { GitPullRequest } from 'lucide-react';
import { useState } from 'react';

import PRCard from '@/components/pr-list/PRCard';
import PRListEmpty from '@/components/pr-list/PRListEmpty';
import PRProjectFilter from '@/components/pr-list/PRProjectFilter';
import PRStatusFilter from '@/components/pr-list/PRStatusFilter';
import { useProjectsQuery, usePRsQuery } from '@/lib/queries/prs';
import { groupStacks } from '@/lib/stack-grouping';

export default function Home() {
  const [statusFilter, setStatusFilter] = useState<string>('default');
  const [projectFilter, setProjectFilter] = useState<string | null>(null);
  const { data, isLoading } = usePRsQuery(statusFilter, projectFilter);
  const { data: projectsData } = useProjectsQuery();
  const prs = data?.prs ?? [];

  return (
    <main className="container">
      <Group justify="space-between" mb="lg">
        <Title order={1} fz={24} display="flex" style={{ alignItems: 'center', gap: 12 }}>
          <GitPullRequest size={28} />
          Pull Requests
        </Title>
        <Group gap="sm">
          <PRProjectFilter
            projects={projectsData?.projects ?? []}
            value={projectFilter}
            onChange={setProjectFilter}
          />
          <PRStatusFilter value={statusFilter} onChange={setStatusFilter} />
        </Group>
      </Group>

      {isLoading ? (
        <Center py={64} c="dimmed" role="status">
          <Group gap="xs">
            <Loader size="sm" />
            Loading pull requests...
          </Group>
        </Center>
      ) : prs.length === 0 ? (
        <PRListEmpty filtered={(projectsData?.projects.length ?? 0) > 0} />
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
