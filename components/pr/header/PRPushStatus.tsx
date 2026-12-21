import { Skeleton } from '@mantine/core';

import PushStatusBadge from '@/components/shared/PushStatusBadge';
import { usePRGitStatusQuery } from '@/lib/queries/prs';

type PRPushStatusProps = {
  uuid: string;
  // The badge's font and icon size in pixels.
  size?: number;
};

// How often the PR page requests a PR's push status again, which changes when
// its branch is pushed or fetched, outside claude-reviewer.
const REFETCH_INTERVAL = 30_000;

// The push status badge of the PR `uuid`, requested from GET
// /api/prs/[id]/git-status separately from the PR. Renders a skeleton until
// it has loaded, and nothing when the PR has no push status (closed, merged,
// or its checkout gone) or the request fails.
export default function PRPushStatus({ uuid, size }: PRPushStatusProps) {
  const { data, isError } = usePRGitStatusQuery(uuid, true, REFETCH_INTERVAL);
  if (isError) return null;
  if (!data) {
    return (
      <Skeleton
        component="span"
        display="inline-block"
        h={size ?? 14}
        w={72}
        radius="sm"
        aria-hidden
      />
    );
  }
  return data.push_status ? <PushStatusBadge push={data.push_status} size={size} /> : null;
}
