import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { Check, ChevronDown, FileText, GitCommit } from 'lucide-react';

import { CommandPalette } from './CommandPalette';
import { useRegisterCommands } from '@/lib/commands';
import { HOTKEYS } from '@/lib/keyboard';

const noop = () => {};

// Registers commands like the ones a PR page registers.
const WithPageCommands: Decorator = (Story) => {
  useRegisterCommands('story', [
    {
      group: 'Review',
      commands: [
        {
          id: 'next-file',
          label: 'Next file',
          icon: ChevronDown,
          hotkey: HOTKEYS.nextFile,
          run: noop,
        },
        {
          id: 'file-reviewed',
          label: 'Mark the file reviewed',
          icon: Check,
          hotkey: HOTKEYS.fileReviewed,
          run: noop,
        },
      ],
    },
    {
      group: 'Commits',
      commands: [
        {
          id: 'commit-a',
          label: 'Add the orders table',
          description: '3f2a9c1',
          icon: GitCommit,
          run: noop,
        },
      ],
    },
    {
      group: 'Files',
      commands: [
        { id: 'file-a', label: 'app/orders/page.tsx', icon: FileText, run: noop },
        { id: 'file-b', label: 'lib/orders.ts', icon: FileText, run: noop },
      ],
    },
  ]);
  return <Story />;
};

const meta = {
  component: CommandPalette,
} satisfies Meta<typeof CommandPalette>;

export default meta;
type Story = StoryObj<typeof meta>;

// Click the button, or press ⌘K (Ctrl+K), to open the palette.
export const Closed: Story = {};

// Only the app's sections and the keyboard shortcuts.
export const Open: Story = {
  args: { defaultOpened: true },
};

export const WithPageCommandsOpen: Story = {
  args: { defaultOpened: true },
  decorators: [WithPageCommands],
};
