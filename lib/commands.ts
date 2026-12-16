'use client';

import type { LucideIcon } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';

// An entry in the command palette (see CommandPalette).
export interface Command {
  id: string;
  label: string;
  description?: string;
  // Searched along with the label and description, but not shown.
  keywords?: string[];
  icon?: LucideIcon;
  // The shortcut that runs it too, in useHotkeys notation (see HOTKEYS).
  hotkey?: string;
  run: () => void;
}

export interface CommandGroup {
  group: string;
  commands: Command[];
}

// The commands a page adds to the palette, by the key it registered them
// under, in registration order. A module-level store rather than a context,
// because the palette renders in the app header, outside the page.
let registered = new Map<string, CommandGroup[]>();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const setRegistered = (next: Map<string, CommandGroup[]>) => {
  registered = next;
  for (const listener of listeners) listener();
};

// Every registered group, for the palette.
export const useRegisteredCommands = (): Map<string, CommandGroup[]> =>
  useSyncExternalStore(
    subscribe,
    () => registered,
    () => registered,
  );

// Adds `groups` to the palette while the calling component is mounted.
// Called on every render with the latest groups, so their `run` functions
// use the component's current state.
export const useRegisterCommands = (key: string, groups: CommandGroup[]) => {
  useEffect(() => {
    setRegistered(new Map(registered).set(key, groups));
  });
  useEffect(
    () => () => {
      const next = new Map(registered);
      next.delete(key);
      setRegistered(next);
    },
    [key],
  );
};
