'use client';

import { Badge, Button, Group } from '@mantine/core';
import Link from 'next/link';
import type { ReactNode } from 'react';

interface NavTabProps {
  href: string;
  active: boolean;
  icon?: ReactNode;
  // Shown in a badge after the label, wide enough for three digits so the
  // tabs after it don't move when the count changes.
  count?: number;
  // Shown after the count, e.g. a warning icon.
  extra?: ReactNode;
  title?: string;
  children: ReactNode;
}

// A row of NavTabs on a raised background, as in the AppHeader and above a PR.
export function NavTabList({ children, ...props }: { children: ReactNode; 'aria-label'?: string }) {
  return (
    <Group
      component="nav"
      gap={4}
      p={4}
      bg="var(--gh-surface)"
      w="fit-content"
      style={{ borderRadius: 6 }}
      {...props}
    >
      {children}
    </Group>
  );
}

// A tab that links to a page. The active tab has aria-current="page".
export default function NavTab({ href, active, icon, count, extra, title, children }: NavTabProps) {
  const rightSection =
    count !== undefined || extra ? (
      <Group gap={6} wrap="nowrap">
        {count !== undefined && (
          <Badge
            size="sm"
            bg={active ? 'var(--gh-border-strong)' : 'var(--gh-border)'}
            c="var(--gh-fg)"
            miw="4em"
            style={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {count}
          </Badge>
        )}
        {extra}
      </Group>
    ) : undefined;

  return (
    <Button
      component={Link}
      href={href}
      aria-current={active ? 'page' : undefined}
      title={title}
      variant="subtle"
      color="gray"
      fw={500}
      leftSection={icon}
      rightSection={rightSection}
      bg={active ? 'var(--gh-border)' : undefined}
      c={active ? 'var(--gh-fg)' : 'var(--gh-fg-muted)'}
    >
      {children}
    </Button>
  );
}
