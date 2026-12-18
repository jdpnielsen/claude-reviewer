'use client';

import { ActionIcon, Tooltip } from '@mantine/core';
import { Spotlight, spotlight, type SpotlightActionGroupData } from '@mantine/spotlight';
import { Keyboard, MessageSquareOff, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { SECTIONS } from '@/components/app-shell/HeaderNav';
import { Hotkey, openKeyboardShortcuts } from '@/components/app-shell/KeyboardShortcuts';
import { type CommandGroup, useRegisteredCommands } from '@/lib/commands';
import { useHideResolvedComments } from '@/lib/hide-resolved-comments';
import { HOTKEYS, hotkeyLabel } from '@/lib/keyboard';

const toActions = ({ group, commands }: CommandGroup): SpotlightActionGroupData => ({
  group,
  actions: commands.map(({ id, label, description, keywords, icon: Icon, hotkey, run }) => ({
    id,
    label,
    description,
    keywords,
    leftSection: Icon && <Icon size={16} />,
    rightSection: hotkey && <Hotkey hotkey={hotkey} />,
    onClick: run,
  })),
});

// The app header's button that opens the command palette, and the palette.
// ⌘K (Ctrl+K) opens it too. It lists the app's sections and the keyboard
// shortcuts, the settings it can toggle, and the commands the page
// registered with useRegisterCommands.
// `defaultOpened` opens it on mount, for stories.
export function CommandPalette({ defaultOpened = false }: { defaultOpened?: boolean }) {
  useEffect(() => {
    if (defaultOpened) spotlight.open();
  }, [defaultOpened]);
  const router = useRouter();
  const registered = useRegisteredCommands();
  const [hideResolvedComments, setHideResolvedComments] = useHideResolvedComments();
  const groups: CommandGroup[] = [
    ...[...registered.values()].flat(),
    {
      group: 'Go to',
      commands: SECTIONS.map(({ href, label, icon }) => ({
        id: `go-to-${href}`,
        label,
        icon,
        run: () => router.push(href),
      })),
    },
    {
      group: 'Settings',
      commands: [
        {
          id: 'hide-resolved-comments',
          label: hideResolvedComments
            ? 'Show resolved comments in the Files tab'
            : 'Hide resolved comments in the Files tab',
          icon: MessageSquareOff,
          run: () => setHideResolvedComments(!hideResolvedComments),
        },
      ],
    },
    {
      group: 'Help',
      commands: [
        {
          id: 'keyboard-shortcuts',
          label: 'Keyboard shortcuts',
          icon: Keyboard,
          hotkey: HOTKEYS.keyboardShortcuts,
          run: openKeyboardShortcuts,
        },
      ],
    },
  ];
  return (
    <>
      <Tooltip label={`Command palette (${hotkeyLabel(HOTKEYS.commandPalette)})`}>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="lg"
          aria-label="Command palette"
          onClick={spotlight.open}
        >
          <Search size={18} />
        </ActionIcon>
      </Tooltip>
      <Spotlight
        actions={groups.map(toActions)}
        shortcut={HOTKEYS.commandPalette}
        nothingFound="No matching commands"
        limit={50}
        scrollable
        maxHeight="min(480px, 60dvh)"
        searchProps={{
          leftSection: <Search size={18} />,
          placeholder: 'Search commands, commits and files',
        }}
      />
    </>
  );
}
