import { useQuery } from '@tanstack/react-query';

import { apiClient, buildQuery } from '@/lib/api-client';
import type { PullRequestStatus } from '@/lib/enum';
import type { PRGitStatus } from '@/lib/pr-git-status';

export type PullRequest = {
  uuid: string;
  repo_path: string;
  title: string;
  description: string;
  base_ref: string;
  head_ref: string;
  status: PullRequestStatus;
  created_at: string;
  updated_at: string;
  unresolved_count: number;
};

// How long a fetched PR list, project list or row's git status is used
// before returning to the list or refocusing the window fetches it again.
// Changes made in the app invalidate them sooner (queryKey under 'prs').
const LIST_STALE_TIME = 30_000;

// `project` is a project's path, or null for every project.
export const prsQueryKey = (status: string, project: string | null) =>
  ['prs', { status, project }] as const;

// Fetched once `enabled` is set.
export function usePRsQuery(status: string, project: string | null, enabled = true) {
  return useQuery({
    queryKey: prsQueryKey(status, project),
    enabled,
    staleTime: LIST_STALE_TIME,
    queryFn: () =>
      apiClient.get<{ prs: PullRequest[] }>(
        `/api/prs${buildQuery({
          limit: 50,
          project: project ?? undefined,
          // 'default' and 'all' are virtual filters (no single status); every
          // other value is a real status matched exactly.
          status: status === 'all' || status === 'default' ? undefined : status,
          // 'default' hides merged and closed PRs; 'all' includes them.
          openOnly: status === 'default' ? true : undefined,
        })}`,
      ),
  });
}

export type Project = { path: string; name: string };

export function useProjectsQuery() {
  return useQuery({
    // Under 'prs' so that invalidating the PR lists also refreshes the
    // projects, such as after a PR is deleted.
    queryKey: ['prs', 'projects'] as const,
    staleTime: LIST_STALE_TIME,
    queryFn: () => apiClient.get<{ projects: Project[] }>('/api/projects'),
  });
}

// Under 'prs', so that invalidating the PR lists also refreshes it.
export const prGitStatusQueryKey = (uuid: string) => ['prs', 'git-status', uuid] as const;

// A PR's commit count and push status. Fetched only once `enabled` is set,
// such as when a PR list row is near the visible area, and again every
// `refetchInterval` milliseconds when that is given.
export function usePRGitStatusQuery(uuid: string, enabled: boolean, refetchInterval?: number) {
  return useQuery({
    queryKey: prGitStatusQueryKey(uuid),
    queryFn: () => apiClient.get<PRGitStatus>(`/api/prs/${uuid}/git-status`),
    enabled,
    staleTime: LIST_STALE_TIME,
    refetchInterval,
  });
}
