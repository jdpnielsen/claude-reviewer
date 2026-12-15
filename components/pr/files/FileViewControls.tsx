'use client';

import { Button, Group } from '@mantine/core';
import { Maximize2, Minimize2 } from 'lucide-react';

interface FileViewControlsProps {
  onExpandAll: () => void;
  onCollapseAll: () => void;
  // Whether any file is currently collapsed - i.e. "Expand All" would
  // actually change something. Sets the button's highlight so it doesn't
  // read as an available action when every file is already open.
  canExpand: boolean;
}

// Expand/Collapse all files in the diff view. Scoped to the Files Changed tab,
// so it lives in the tab bar next to the commit selector rather than the header.
// The first of the tab bar's buttons to drop to icons as the viewport narrows -
// see .toolbar-compact-1 in globals.css.
export default function FileViewControls({
  onExpandAll,
  onCollapseAll,
  canExpand,
}: FileViewControlsProps) {
  return (
    <Group gap="xs" wrap="nowrap">
      <Button
        {...BUTTON_PROPS}
        c={canExpand ? 'var(--gh-accent-fg)' : 'dimmed'}
        onClick={onExpandAll}
        title="Expand All"
        aria-label="Expand All"
      >
        <Maximize2 size={12} />
        <span className="toolbar-label">Expand All</span>
      </Button>
      <Button
        {...BUTTON_PROPS}
        c="dimmed"
        onClick={onCollapseAll}
        title="Collapse All"
        aria-label="Collapse All"
      >
        <Minimize2 size={12} />
        <span className="toolbar-label">Collapse All</span>
      </Button>
    </Group>
  );
}

// The icon goes in the label rather than in leftSection, so no gap is left
// beside it when .toolbar-compact-1 hides the label text.
const BUTTON_PROPS = {
  size: 'xs',
  variant: 'default',
  className: 'toolbar-compact-1',
  styles: { label: { gap: 4 } },
} as const;
