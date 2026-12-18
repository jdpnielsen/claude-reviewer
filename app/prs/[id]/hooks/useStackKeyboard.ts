import { useHotkeys } from '@mantine/hooks';

import { HOTKEYS } from '@/lib/keyboard';

type StackLink = { href: string } | null | undefined;

// The "," and "." keys (see HOTKEYS), which open the previous and next PR in
// the stack from every tab of the PR page. They use the same links as the
// commit selector's stack buttons and the command palette (see stackLink in
// page.tsx), which open the adjacent PR on the same tab.
export function useStackKeyboard(
  previousPR: StackLink,
  nextPR: StackLink,
  navigate: (href: string) => void,
): void {
  // Not while a dialog, such as the command palette, is open over the page.
  const open = (link: StackLink) => () => {
    if (link && !document.querySelector('[aria-modal="true"]')) navigate(link.href);
  };
  useHotkeys([
    [HOTKEYS.previousPR, open(previousPR)],
    [HOTKEYS.nextPR, open(nextPR)],
  ]);
}
