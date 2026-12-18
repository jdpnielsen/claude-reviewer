import { nprogress } from '@mantine/nprogress';
import { useMutation } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { QueryProvider } from '@/components/app-shell/QueryProvider';
import { HIDES_PROGRESS } from '@/lib/fetch-progress';

vi.mock('@mantine/nprogress', () => ({
  nprogress: { start: vi.fn<() => void>(), complete: vi.fn<() => void>() },
}));

describe('the progress bar for mutations', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(nprogress.start).mockClear();
  });
  afterEach(() => vi.useRealTimers());

  const pendingMutation = (meta?: Record<string, unknown>) =>
    renderHook(() => useMutation({ mutationFn: () => new Promise(() => {}), meta }), {
      wrapper: QueryProvider,
    });

  test('shows for a pending mutation', () => {
    const { result } = pendingMutation();
    act(() => result.current.mutate());
    // TanStack Query notifies its observers on a timer, then the bar waits
    // SHOW_AFTER_MS.
    act(() => vi.advanceTimersByTime(0));
    act(() => vi.advanceTimersByTime(250));
    expect(nprogress.start).toHaveBeenCalled();
  });

  test('does not show for one whose meta is HIDES_PROGRESS', () => {
    const { result } = pendingMutation(HIDES_PROGRESS);
    act(() => result.current.mutate());
    // TanStack Query notifies its observers on a timer, then the bar waits
    // SHOW_AFTER_MS.
    act(() => vi.advanceTimersByTime(0));
    act(() => vi.advanceTimersByTime(250));
    expect(nprogress.start).not.toHaveBeenCalled();
  });
});
