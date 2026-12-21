'use client';

import { Anchor, Badge, Code, Group, Stack, Text } from '@mantine/core';
import { AlertTriangle, GitPullRequest, Layers } from 'lucide-react';
import Link from 'next/link';

import PRPushStatus from './PRPushStatus';
import classes from './StackNavigator.module.css';
import StackRail from '@/components/shared/StackRail';
import CopyableText from '@/components/shared/ui/CopyableText';
import { statusConfig } from '@/lib/pr-status';
import type { StackEntry } from '@/lib/stack';
import { isOpenStatus, treeGuides } from '@/lib/stack-grouping';

type StackNavigatorProps = {
  stack: StackEntry[];
  currentUuid: string;
};

// The entry `stack[index]` is stacked on: the nearest earlier entry one level
// shallower, since the stack is flattened depth-first.
function parentOf(stack: StackEntry[], index: number): StackEntry | null {
  const { depth } = stack[index];
  for (let i = index - 1; i >= 0; i--) {
    if (stack[i].depth === depth - 1) return stack[i];
  }
  return null;
}

// The Stack tab: every PR in the current one's stack, root first, as a tree
// linking to each. A PR whose parent has moved on since it was cut is flagged
// with the CLI command that restacks it - the web UI doesn't rewrite branches
// itself.
export default function StackNavigator({ stack, currentUuid }: StackNavigatorProps) {
  const guides = treeGuides(stack.map((e) => e.depth));

  return (
    <section aria-label="PR stack">
      <Group gap="xs" mb="sm" fz="sm" c="dimmed">
        <Layers size={16} />
        {stack.length} PRs stacked on <Code c="var(--gh-fg)">{stack[0].base_ref}</Code>
      </Group>
      <Stack
        component="ol"
        gap={1}
        m={0}
        p={0}
        bg="var(--gh-border)"
        style={{
          listStyle: 'none',
          border: '1px solid var(--gh-border)',
          borderRadius: 8,
          overflow: 'hidden',
        }}
      >
        {stack.map((entry, index) => {
          const current = entry.uuid === currentUuid;
          const status = statusConfig[entry.status];
          const parent = entry.stale ? parentOf(stack, index) : null;
          return (
            <li
              key={entry.uuid}
              className={classes.row}
              data-current={current || undefined}
              style={{ paddingLeft: `calc(1rem + ${entry.depth} * var(--rail-step))` }}
            >
              <StackRail depth={entry.depth} {...guides[index]} />
              <GitPullRequest size={16} className={classes.icon} style={{ color: status.color }} />
              <div className={classes.body}>
                <Group gap="xs" align="baseline" wrap="nowrap" fw={600} fz={15} miw={0}>
                  {current ? (
                    <>
                      <Text
                        span
                        inherit
                        c="var(--gh-fg-strong)"
                        className={classes.title}
                        aria-current="page"
                      >
                        {entry.title}
                      </Text>
                      <Badge size="xs" variant="outline" color="blue" style={{ flexShrink: 0 }}>
                        This PR
                      </Badge>
                    </>
                  ) : (
                    <Anchor
                      component={Link}
                      href={`/prs/${entry.uuid}/stack`}
                      inherit
                      className={classes.title}
                    >
                      {entry.title}
                    </Anchor>
                  )}
                </Group>
                <Group
                  gap="2px 12px"
                  mt={4}
                  fz={13}
                  c="dimmed"
                  ff="monospace"
                  className={classes.meta}
                >
                  <span>#{entry.uuid}</span>
                  <span>
                    {entry.base_ref} ← {entry.head_ref}
                  </span>
                  {isOpenStatus(entry.status) && <PRPushStatus uuid={entry.uuid} size={13} />}
                </Group>
                {parent && (
                  <Text size="13px" mt="xs" c="var(--gh-attention-fg)">
                    <AlertTriangle size={13} style={{ marginRight: 6, verticalAlign: -2 }} />
                    {parent.head_ref} has moved on - restack with
                    <CopyableText
                      text={`claude-reviewer restack ${parent.uuid}`}
                      title="Copy the restack command"
                      className={classes.command}
                    >
                      <Code>claude-reviewer restack {parent.uuid}</Code>
                    </CopyableText>
                  </Text>
                )}
              </div>
              <Text
                span
                size="xs"
                fw={500}
                className={classes.status}
                style={{ color: status.color }}
              >
                {status.label}
              </Text>
            </li>
          );
        })}
      </Stack>
      <Text size="13px" mt="sm" c="var(--gh-fg-subtle)">
        Stacks merge bottom-up. Closing a PR as merged rebases the ones stacked on it onto its base
        branch.
      </Text>
    </section>
  );
}
