import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { usePendingReviewedMarks, useSetReviewedMutation } from '@/app/prs/[id]/queries';
import { apiClient } from '@/lib/api-client';
import { ReviewedTarget } from '@/lib/enum';

afterEach(() => vi.restoreAllMocks());

describe('useSetReviewedMutation', () => {
  let queryClient: QueryClient;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const useHooks = () => ({
    mutation: useSetReviewedMutation('pr1'),
    pending: usePendingReviewedMarks('pr1'),
  });

  beforeEach(() => {
    queryClient = new QueryClient();
    vi.spyOn(window, 'alert').mockImplementation(() => {});
  });

  test('stays pending until the polled query is refetched', async () => {
    vi.spyOn(apiClient, 'post').mockResolvedValue({ success: true });
    let refetched: () => void = () => {};
    vi.spyOn(queryClient, 'invalidateQueries').mockReturnValue(
      new Promise<void>((resolve) => (refetched = resolve)),
    );
    const { result } = renderHook(useHooks, { wrapper });
    const params = {
      target: ReviewedTarget.File,
      filePath: 'a.ts',
      commitSha: null,
      reviewed: true,
    } as const;

    act(() => result.current.mutation.mutate(params));

    await waitFor(() => expect(queryClient.invalidateQueries).toHaveBeenCalled());
    expect(apiClient.post).toHaveBeenCalledWith('/api/prs/pr1/reviewed', {
      filePath: 'a.ts',
      commitSha: null,
    });
    expect(result.current.pending).toEqual([params]);
    await act(async () => refetched());
    await waitFor(() => expect(result.current.pending).toEqual([]));
  });

  test('drops a failed mark from the pending ones and says what failed', async () => {
    vi.spyOn(apiClient, 'delete').mockRejectedValue(new Error('boom'));
    const { result } = renderHook(useHooks, { wrapper });

    act(() =>
      result.current.mutation.mutate({
        target: ReviewedTarget.Commit,
        commitSha: 'c1',
        filePaths: ['a.ts'],
        reviewed: false,
      }),
    );

    await waitFor(() => expect(result.current.mutation.isError).toBe(true));
    expect(apiClient.delete).toHaveBeenCalledWith('/api/prs/pr1/reviewed/commit?commit=c1');
    expect(result.current.pending).toEqual([]);
    expect(window.alert).toHaveBeenCalledWith('Error unmarking commit reviewed');
  });
});
