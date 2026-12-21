import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';

import { PR_LIST_PROJECT_KEY, usePRListProject } from '@/lib/pr-list-project';

describe('usePRListProject', () => {
  afterEach(() => {
    localStorage.removeItem(PR_LIST_PROJECT_KEY);
  });

  test('reads the stored project, and is null when none is stored', () => {
    expect(renderHook(() => usePRListProject()).result.current[0]).toBeNull();

    localStorage.setItem(PR_LIST_PROJECT_KEY, '/repos/shop');
    expect(renderHook(() => usePRListProject()).result.current[0]).toBe('/repos/shop');
  });

  test('setProject stores the project, and removes it for null', () => {
    const { result } = renderHook(() => usePRListProject());

    act(() => result.current[1]('/repos/shop'));
    expect(result.current[0]).toBe('/repos/shop');
    expect(localStorage.getItem(PR_LIST_PROJECT_KEY)).toBe('/repos/shop');

    act(() => result.current[1](null));
    expect(result.current[0]).toBeNull();
    expect(localStorage.getItem(PR_LIST_PROJECT_KEY)).toBeNull();
  });

  test('updates when another tab changes the stored project', () => {
    const { result } = renderHook(() => usePRListProject());
    act(() => {
      localStorage.setItem(PR_LIST_PROJECT_KEY, '/repos/api');
      window.dispatchEvent(new StorageEvent('storage', { key: PR_LIST_PROJECT_KEY }));
    });
    expect(result.current[0]).toBe('/repos/api');
  });
});
