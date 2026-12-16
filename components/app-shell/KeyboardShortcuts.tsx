'use client';

import { ActionIcon, Group, Kbd, Modal, Stack, Table, Text, Tooltip } from '@mantine/core';
import { useDisclosure, useHotkeys } from '@mantine/hooks';
import { Keyboard } from 'lucide-react';
import { Fragment } from 'react';

import { FORMAT_SHORTCUTS, modKey } from '@/lib/keyboard';

interface Shortcut {
  // Each entry is one key combination; "+" joins keys pressed together.
  keys: string[];
  action: string;
}

interface ShortcutGroup {
  title: string;
  shortcuts: Shortcut[];
}

// The shortcuts, by where they apply. MOD stands for the modifier key, which
// shortcutGroups replaces with ⌘ or Ctrl for the browser's system.
const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Anywhere',
    shortcuts: [{ keys: ['?'], action: 'Show keyboard shortcuts' }],
  },
  {
    title: 'Diff',
    shortcuts: [
      { keys: ['Enter', 'Space'], action: 'Comment on the focused line number' },
      { keys: ['Shift+Click'], action: 'Extend the comment to more lines' },
    ],
  },
  {
    title: 'Comment editor',
    shortcuts: [
      { keys: ['MOD+Enter'], action: 'Save the comment, or submit the review' },
      { keys: ['Esc'], action: 'Cancel, asking first if there are changes' },
      { keys: [`MOD+${FORMAT_SHORTCUTS.bold.toUpperCase()}`], action: 'Bold' },
      { keys: [`MOD+${FORMAT_SHORTCUTS.italic.toUpperCase()}`], action: 'Italic' },
      { keys: [`MOD+${FORMAT_SHORTCUTS.code.toUpperCase()}`], action: 'Code' },
      { keys: [`MOD+${FORMAT_SHORTCUTS.link.toUpperCase()}`], action: 'Link' },
    ],
  },
];

const shortcutGroups = (): ShortcutGroup[] => {
  const mod = modKey().replace(/\+$/, '');
  return SHORTCUT_GROUPS.map((group) => ({
    ...group,
    shortcuts: group.shortcuts.map((s) => ({
      ...s,
      keys: s.keys.map((k) => k.replace('MOD', mod)),
    })),
  }));
};

function Keys({ combo }: { combo: string }) {
  return (
    <Group gap={4} wrap="nowrap">
      {combo.split('+').map((key, i) => (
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
        {shortcutGroups().map((group) => (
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
                        {s.keys.map((combo, i) => (
                          <Fragment key={combo}>
                            {i > 0 && (
                              <Text span size="xs" c="dimmed">
                                or
                              </Text>
                            )}
                            <Keys combo={combo} />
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
  const [opened, { open, close, toggle }] = useDisclosure(defaultOpened);
  useHotkeys([['shift+?', toggle]]);
  return (
    <>
      <Tooltip label="Keyboard shortcuts (?)">
        <ActionIcon
          variant="subtle"
          color="gray"
          size="lg"
          aria-label="Keyboard shortcuts"
          onClick={open}
        >
          <Keyboard size={18} />
        </ActionIcon>
      </Tooltip>
      <KeyboardShortcutsModal opened={opened} onClose={close} />
    </>
  );
}
