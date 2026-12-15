'use client';

import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

interface DisclosureRowProps {
  className: string;
  expanded: boolean;
  onToggle: () => void;
  chevronSize?: number;
  children: ReactNode;
}

// A header row that expands or collapses the section below it, on a click
// or on Enter or Space. A div with role="button" rather than a <button>, so
// the row can contain links and buttons of its own.
export default function DisclosureRow({
  className,
  expanded,
  onToggle,
  chevronSize = 14,
  children,
}: DisclosureRowProps) {
  return (
    <div
      className={className}
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
      onClick={onToggle}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onToggle();
        }
      }}
    >
      {expanded ? <ChevronDown size={chevronSize} /> : <ChevronRight size={chevronSize} />}
      {children}
    </div>
  );
}
