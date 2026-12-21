import { Group, Skeleton } from '@mantine/core';
import { GitCommit } from 'lucide-react';

import PushStatusBadge from '@/components/shared/PushStatusBadge';
import { usePRGitStatusQuery } from '@/lib/queries/prs';

type PRGitBadgesProps = {
  uuid: string;
  // Whether the PR is open, so it has a push status to show.
  open: boolean;
  enabled: boolean;
};

// A PR list row's commit count and push status, fetched once `enabled` is
// set. Until they have loaded, renders a skeleton of each (of the commit
// count alone for a PR that isn't open); leaves out a value that is null, and
// renders nothing if the request fails.
export default function PRGitBadges({ uuid, open, enabled }: PRGitBadgesProps) {
  const { data, isError } = usePRGitStatusQuery(uuid, enabled);
  if (isError) return null;
  if (!data) {
    return (
      <>
        <Skeleton component="span" display="inline-block" h={14} w={64} radius="sm" aria-hidden />
        {open && (
          <Skeleton component="span" display="inline-block" h={14} w={72} radius="sm" aria-hidden />
        )}
      </>
    );
  }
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
