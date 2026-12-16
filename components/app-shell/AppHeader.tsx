'use client';

import { Anchor, Box, Group, Text } from '@mantine/core';
import { GitPullRequest } from 'lucide-react';
import Link from 'next/link';

import { CommandPalette } from '@/components/app-shell/CommandPalette';
import { HeaderNav } from '@/components/app-shell/HeaderNav';
import { KeyboardShortcuts } from '@/components/app-shell/KeyboardShortcuts';

// The bar across the top of every page: the app name, linking to the PR
// list, the section tabs, and the buttons for the command palette and the
// keyboard shortcuts. On a phone the name and the tab labels are
// hidden, leaving their icons. A client component because a server component
// cannot pass Link to Anchor as its component.
export function AppHeader() {
  return (
    <Group
      component="header"
      justify="space-between"
      wrap="nowrap"
      px={{ base: 'sm', sm: 'xl' }}
      py={{ base: 'xs', sm: 'md' }}
      bg="var(--gh-canvas-subtle)"
      style={{ borderBottom: '1px solid var(--gh-border)' }}
    >
      <Group gap="lg" wrap="nowrap" miw={0}>
        <Anchor
          component={Link}
          href="/"
          c="inherit"
          underline="never"
          fw={600}
          fz="xl"
          aria-label="Claude Reviewer"
          style={{ display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}
        >
          <GitPullRequest size={24} />
          <Box component="span" visibleFrom="xs">
            Claude Reviewer
          </Box>
        </Anchor>
        <HeaderNav />
      </Group>
      <Group gap="md" wrap="nowrap">
        <Text size="sm" c="dimmed" visibleFrom="md">
          Local Code Review System
        </Text>
        <Group gap={4} wrap="nowrap">
          <CommandPalette />
          <KeyboardShortcuts />
        </Group>
      </Group>
    </Group>
  );
}
