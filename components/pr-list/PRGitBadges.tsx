import { Group } from '@mantine/core';
import { GitCommit } from 'lucide-react';

import PushStatusBadge from '@/components/shared/PushStatusBadge';
import { usePRGitStatusQuery } from '@/lib/queries/prs';

// A PR list row's commit count and push status, fetched once `enabled` is
// set. Renders nothing until they have loaded, and leaves out a value that is
// null.
export default function PRGitBadges({ uuid, enabled }: { uuid: string; enabled: boolean }) {
  const { data } = usePRGitStatusQuery(uuid, enabled);
  if (!data) return null;
  const { commit_count, push_status } = data;
  return (
    <>
      {commit_count !== null && (
        <Group component="span" gap={4} title="Commits">
          <GitCommit size={14} />
          {commit_count} {commit_count === 1 ? 'commit' : 'commits'}
        </Group>
      )}
      {push_status && <PushStatusBadge push={push_status} />}
    </>
  );
}
