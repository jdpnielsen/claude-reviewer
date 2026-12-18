'use client';

import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useIsMutating,
} from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

import { useFetchProgress } from '@/lib/fetch-progress';

export function QueryProvider({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Errors here are almost always real API failures (bad input, 404,
            // 500), not flaky network blips - retrying them 3x by default just
            // delays the error reaching the UI.
            retry: 1,
          },
        },
        // Most call sites in this app only ever logged fetch failures to the
        // console rather than surfacing them - this restores that as the
        // default for every query/mutation. Call sites that need to show the
        // user something (alert, inline error state) add their own onError
        // on top; it runs in addition to this, not instead of it. A query
        // that expects some failures and handles them itself says which in
        // `meta.isExpectedError` (see usePRQuery), and those aren't logged.
        queryCache: new QueryCache({
          onError: (error, query) => {
            const isExpectedError = query.meta?.isExpectedError;
            if (typeof isExpectedError === 'function' && isExpectedError(error)) return;
            console.error(error);
          },
        }),
        mutationCache: new MutationCache({
          onError: (error) => console.error(error),
        }),
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <MutationProgress />
      {children}
    </QueryClientProvider>
  );
}

// Shows the progress bar while a mutation is pending, such as closing a PR
// or syncing it. A mutation whose meta is HIDES_PROGRESS, such as adding a
// comment, shows its result before the request completes, so it shows no
// bar. It isn't shown here for queries, since some refetch every few
// seconds; a page shows it for the queries it depends on, as the PR page
// does for usePRQuery.
function MutationProgress() {
  useFetchProgress(
    useIsMutating({ predicate: (mutation) => mutation.meta?.hidesProgress !== true }) > 0,
  );
  return null;
}
