import { useLocalStorage } from '@mantine/hooks';

// Whether the Files tab shows diffs made with `git diff -w`, without lines
// that differ only in whitespace. Stored in localStorage, so the setting
// applies to every PR.
export function useHideWhitespace() {
  return useLocalStorage<boolean>({
    key: 'claude-reviewer-hide-whitespace',
    defaultValue: false,
  });
}
