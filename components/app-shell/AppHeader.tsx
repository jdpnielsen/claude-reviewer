'use client';

import { Anchor, Group, Text } from '@mantine/core';
import { GitPullRequest } from 'lucide-react';
import Link from 'next/link';

import { HeaderNav } from '@/components/app-shell/HeaderNav';

// The bar across the top of every page: the app name, linking to the PR
// list, and the section tabs. A client component because a server component
// cannot pass Link to Anchor as its component.
export function AppHeader() {
  return (
    <Group
      component="header"
      justify="space-between"
      px="xl"
      py="md"
      bg="var(--gh-canvas-subtle)"
      style={{ borderBottom: '1px solid var(--gh-border)' }}
    >
      <Group gap="lg">
        <Anchor
          component={Link}
          href="/"
          c="inherit"
          underline="never"
          fw={600}
          fz="xl"
          style={{ display: 'flex', alignItems: 'center', gap: 12 }}
        >
          <GitPullRequest size={24} />
          Claude Reviewer
        </Anchor>
        <HeaderNav />
      </Group>
      <Text size="sm" c="dimmed">
        Local Code Review System
      </Text>
    </Group>
  );
}
