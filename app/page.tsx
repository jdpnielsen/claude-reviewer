'use client';

import { Center, Group, Loader } from '@mantine/core';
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
      <div className="pr-list-header">
        <h1>
          <GitPullRequest size={28} />
          Pull Requests
        </h1>
        <PRStatusFilter value={statusFilter} onChange={setStatusFilter} />
      </div>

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
        <div className="pr-list">
          {groupStacks(prs).map((row) => (
            <PRCard key={row.pr.uuid} {...row} />
          ))}
        </div>
      )}
    </main>
  );
}
