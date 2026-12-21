import type { Decorator } from '@storybook/nextjs-vite';
import { useQueryClient } from '@tanstack/react-query';

import type { PRGitStatus } from '../lib/pr-git-status';
import { prGitStatusQueryKey } from '../lib/queries/prs';

/**
 * Sets the data of usePRGitStatusQuery for each PR uuid in
 * `parameters.gitStatuses`. A uuid set to null is left loading: its query is
 * given a request that never settles, so the component requests nothing.
 */
export const withGitStatus: Decorator = (Story, { parameters }) => {
  const queryClient = useQueryClient();
  const statuses = (parameters.gitStatuses ?? {}) as Record<string, PRGitStatus | null>;
  for (const [uuid, status] of Object.entries(statuses)) {
    const queryKey = prGitStatusQueryKey(uuid);
    if (status) {
      queryClient.setQueryData(queryKey, status);
    } else if (!queryClient.getQueryState(queryKey)) {
      void queryClient.prefetchQuery({ queryKey, queryFn: () => new Promise<never>(() => {}) });
    }
  }
  return <Story />;
};
