'use client';

import { ActionIcon, Group, Kbd, Modal, Stack, Table, Text, Tooltip } from '@mantine/core';
import { useHotkeys } from '@mantine/hooks';
import { Keyboard } from 'lucide-react';
import { Fragment, useEffect, useSyncExternalStore } from 'react';

import { FORMAT_SHORTCUTS, HOTKEYS, formatHotkey } from '@/lib/keyboard';

interface Shortcut {
  // Alternative combinations, in useHotkeys notation (see formatHotkey).
  hotkeys: string[];
  action: string;
}

interface ShortcutGroup {
  title: string;
  shortcuts: Shortcut[];
}

// The shortcuts, by where they apply.
const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Anywhere',
    shortcuts: [
      { hotkeys: [HOTKEYS.commandPalette], action: 'Open the command palette' },
      { hotkeys: [HOTKEYS.keyboardShortcuts], action: 'Show keyboard shortcuts' },
    ],
  },
  {
    title: 'Pull request',
    shortcuts: [
      { hotkeys: [HOTKEYS.nextPR, HOTKEYS.previousPR], action: 'Next or previous PR in the stack' },
    ],
  },
  {
    title: 'Files changed',
    shortcuts: [
      { hotkeys: [HOTKEYS.nextFile, HOTKEYS.previousFile], action: 'Next or previous file' },
      { hotkeys: [HOTKEYS.toggleFile], action: 'Expand or collapse the file' },
      { hotkeys: [HOTKEYS.fileReviewed], action: 'Mark the file reviewed' },
      { hotkeys: [HOTKEYS.nextCommit, HOTKEYS.previousCommit], action: 'Next or previous commit' },
      { hotkeys: [HOTKEYS.commitReviewed], action: 'Mark the commit reviewed' },
      { hotkeys: [HOTKEYS.messageReviewed], action: 'Mark the commit message reviewed' },
    ],
  },
  {
    title: 'Diff',
    shortcuts: [
      { hotkeys: ['enter', 'space'], action: 'Comment on the focused line number' },
      { hotkeys: ['shift+click'], action: 'Extend the comment to more lines' },
    ],
  },
  {
    title: 'Comment editor',
    shortcuts: [
      { hotkeys: ['mod+enter'], action: 'Save the comment, or submit the review' },
      { hotkeys: ['esc'], action: 'Cancel, asking first if there are changes' },
      { hotkeys: [`mod+${FORMAT_SHORTCUTS.bold}`], action: 'Bold' },
      { hotkeys: [`mod+${FORMAT_SHORTCUTS.italic}`], action: 'Italic' },
      { hotkeys: [`mod+${FORMAT_SHORTCUTS.code}`], action: 'Code' },
      { hotkeys: [`mod+${FORMAT_SHORTCUTS.link}`], action: 'Link' },
    ],
  },
];

// Whether the dialog is open, in a module-level store so the command
// palette can open it too.
let opened = false;
const listeners = new Set<() => void>();
const setOpened = (next: boolean) => {
  opened = next;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const openKeyboardShortcuts = () => setOpened(true);

// The keys of one combination, as Kbd elements joined by "+".
export function Hotkey({ hotkey }: { hotkey: string }) {
  return (
    <Group gap={4} wrap="nowrap">
      {formatHotkey(hotkey).map((key, i) => (
        <Fragment key={key}>
          {i > 0 && (
            <Text span size="xs" c="dimmed">
              +
            </Text>
          )}
          <Kbd size="xs">{key}</Kbd>
        </Fragment>
      ))}
    </Group>
  );
}

// The list of keyboard shortcuts, in a dialog.
function KeyboardShortcutsModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  return (
    <Modal opened={opened} onClose={onClose} title="Keyboard shortcuts" size="md">
      <Stack gap="lg">
        {SHORTCUT_GROUPS.map((group) => (
          <Stack key={group.title} gap={4}>
            <Text size="sm" fw={600}>
              {group.title}
            </Text>
            <Table verticalSpacing={6} horizontalSpacing={0} withRowBorders={false}>
              <Table.Tbody>
                {group.shortcuts.map((s) => (
                  <Table.Tr key={s.action}>
                    <Table.Td fz="sm" pr="md">
                      {s.action}
                    </Table.Td>
                    <Table.Td w="1%">
                      <Group gap={6} wrap="nowrap" justify="flex-end">
                        {s.hotkeys.map((hotkey, i) => (
                          <Fragment key={hotkey}>
                            {i > 0 && (
                              <Text span size="xs" c="dimmed">
                                or
                              </Text>
                            )}
                            <Hotkey hotkey={hotkey} />
                          </Fragment>
                        ))}
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Stack>
        ))}
      </Stack>
    </Modal>
  );
}

// The app header's button that opens the list of keyboard shortcuts. "?"
// opens it too, except while typing in a text field.
export function KeyboardShortcuts({ defaultOpened = false }: { defaultOpened?: boolean }) {
  const isOpened = useSyncExternalStore(
    subscribe,
    () => opened,
    () => false,
  );
  useEffect(() => {
    if (defaultOpened) setOpened(true);
    return () => setOpened(false);
  }, [defaultOpened]);
  useHotkeys([[HOTKEYS.keyboardShortcuts, () => setOpened(!opened)]]);
  return (
    <>
      <Tooltip label="Keyboard shortcuts (?)">
        <ActionIcon
          variant="subtle"
          color="gray"
          size="lg"
          aria-label="Keyboard shortcuts"
          onClick={openKeyboardShortcuts}
        >
          <Keyboard size={18} />
        </ActionIcon>
      </Tooltip>
      <KeyboardShortcutsModal opened={isOpened} onClose={() => setOpened(false)} />
    </>
  );
}
