import { Button } from '@mantine/core';
import type { ReactNode } from 'react';

interface ToggleButtonProps {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
  title?: string;
  ariaLabel?: string;
  // Drops the label to its icon on a narrow tab bar - see .toolbar-compact-2
  // in globals.css.
  compact?: boolean;
  // Stops the click from reaching a clickable parent, such as a file header
  // that toggles its card.
  stopPropagation?: boolean;
}

// An on/off button, green while on: the "Mark reviewed" buttons and the
// autosquash preview switch. The icon goes in the label rather than in
// leftSection, so no gap is left beside it when .toolbar-compact-2 hides the
// label text.
export default function ToggleButton({
  active,
  onClick,
  icon,
  children,
  title,
  ariaLabel,
  compact = false,
  stopPropagation = false,
}: ToggleButtonProps) {
  return (
    <Button
      size="xs"
      variant={active ? 'light' : 'default'}
      color={active ? 'green' : undefined}
      className={compact ? 'toolbar-compact-2' : undefined}
      styles={{ label: { gap: 6 } }}
      aria-pressed={active}
      onClick={(e) => {
        if (stopPropagation) e.stopPropagation();
        onClick();
      }}
      title={title}
      aria-label={ariaLabel}
    >
      {icon}
      {compact ? <span className="toolbar-label">{children}</span> : children}
    </Button>
  );
}
