import { useQuery } from '@tanstack/react-query';

import { apiClient, buildQuery } from '@/lib/api-client';
import type { PullRequestStatus } from '@/lib/enum';
import type { PushInfo } from '@/lib/push-status';

export interface PullRequest {
  uuid: string;
  repo_path: string;
  title: string;
  description: string;
  base_ref: string;
  head_ref: string;
  status: PullRequestStatus;
  created_at: string;
  updated_at: string;
  // null when the PR's checkout is gone, so the count can't be read from git.
  commit_count: number | null;
  // How the branch compares with its remote-tracking branch (see
  // getPushStatus). null for a closed or merged PR.
  push_status: PushInfo | null;
  unresolved_count: number;
}

// `project` is a project's path, or null for every project.
export const prsQueryKey = (status: string, project: string | null) =>
  ['prs', { status, project }] as const;

export function usePRsQuery(status: string, project: string | null) {
  return useQuery({
    queryKey: prsQueryKey(status, project),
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
    queryFn: () => apiClient.get<{ projects: Project[] }>('/api/projects'),
  });
}
