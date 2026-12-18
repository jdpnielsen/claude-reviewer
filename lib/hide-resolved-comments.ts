import { useLocalStorage } from '@mantine/hooks';

// Whether the Files tab leaves out resolved comment threads. Kept in
// localStorage, so the Settings page and an open PR page use the same value.
export function useHideResolvedComments() {
  return useLocalStorage<boolean>({
    key: 'claude-reviewer-hide-resolved-comments',
    defaultValue: false,
  });
}
