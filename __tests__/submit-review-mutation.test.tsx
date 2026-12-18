import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { prCommentsQueryKey, prQueryKey, useSubmitReviewMutation } from '@/app/prs/[id]/queries';
import type { PRData } from '@/app/prs/[id]/types';
import { apiClient } from '@/lib/api-client';
import { CommentTargetType, PullRequestStatus, ReviewAction } from '@/lib/enum';

const stack = [
  {
    uuid: 'parent',
    title: 'Parent',
    status: PullRequestStatus.Pending,
    head_ref: 'a',
    base_ref: 'main',
    depth: 0,
    stale: false,
  },
  {
    uuid: 'child',
    title: 'Child',
    status: PullRequestStatus.Pending,
    head_ref: 'b',
    base_ref: 'a',
    depth: 1,
    stale: false,
  },
];

const prData = (uuid: string) =>
  ({
    pr: { uuid, status: PullRequestStatus.Pending },
    comments: [],
    stack,
  }) as unknown as PRData;

let queryClient: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  queryClient.setQueryData(prCommentsQueryKey('child'), prData('child'));
  queryClient.setQueryData(prQueryKey('child', null, 'all'), prData('child'));
  // The parent's page, which shows the child in its stack.
  queryClient.setQueryData(prCommentsQueryKey('parent'), prData('parent'));
  vi.spyOn(window, 'alert').mockImplementation(() => {});
  // Leave refetches after the mutation with the optimistic data.
  vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();
});

afterEach(() => vi.restoreAllMocks());

const status = (key: readonly unknown[]) => queryClient.getQueryData<PRData>(key)?.pr.status;
const stackStatus = (key: readonly unknown[]) =>
  queryClient.getQueryData<PRData>(key)?.stack?.find((e) => e.uuid === 'child')?.status;

describe('useSubmitReviewMutation', () => {
  test('shows the status in every cached PR page and the summary before the request completes', async () => {
    let answer: (value: unknown) => void = () => {};
    vi.spyOn(apiClient, 'post').mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { result } = renderHook(() => useSubmitReviewMutation('child'), { wrapper });

    act(() => result.current.mutate({ action: ReviewAction.Approve, summary: 'Looks good' }));

    await waitFor(() =>
      expect(status(prCommentsQueryKey('child'))).toBe(PullRequestStatus.Approved),
    );
    expect(status(prQueryKey('child', null, 'all'))).toBe(PullRequestStatus.Approved);
    expect(stackStatus(prCommentsQueryKey('parent'))).toBe(PullRequestStatus.Approved);
    expect(status(prCommentsQueryKey('parent'))).toBe(PullRequestStatus.Pending);
    const comments = queryClient.getQueryData<PRData>(prCommentsQueryKey('child'))?.comments;
    expect(
      comments?.map((c) => [c.comment.target_type, c.comment.content, c.comment.review_action]),
    ).toEqual([[CommentTargetType.ReviewSummary, 'Looks good', ReviewAction.Approve]]);

    await act(async () => answer({ success: true }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  test('adds no comment without a summary', async () => {
    vi.spyOn(apiClient, 'post').mockResolvedValue({ success: true });
    const { result } = renderHook(() => useSubmitReviewMutation('child'), { wrapper });

    await act(() =>
      result.current.mutateAsync({ action: ReviewAction.RequestChanges, summary: ' ' }),
    );

    expect(status(prCommentsQueryKey('child'))).toBe(PullRequestStatus.ChangesRequested);
    expect(queryClient.getQueryData<PRData>(prCommentsQueryKey('child'))?.comments).toEqual([]);
  });

  test('puts back the status and drops the summary when the review fails', async () => {
    vi.spyOn(apiClient, 'post').mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useSubmitReviewMutation('child'), { wrapper });

    act(() => result.current.mutate({ action: ReviewAction.Approve, summary: 'Looks good' }));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(status(prCommentsQueryKey('child'))).toBe(PullRequestStatus.Pending);
    expect(status(prQueryKey('child', null, 'all'))).toBe(PullRequestStatus.Pending);
    expect(stackStatus(prCommentsQueryKey('parent'))).toBe(PullRequestStatus.Pending);
    expect(queryClient.getQueryData<PRData>(prCommentsQueryKey('child'))?.comments).toEqual([]);
    expect(window.alert).toHaveBeenCalledWith('Error submitting review');
  });
});
