import { Code, Group, Text } from '@mantine/core';
import { GitCommit, GitPullRequest, MessageSquare } from 'lucide-react';
import Link from 'next/link';

import classes from './PRCard.module.css';
import PRStatusBadge from '@/components/shared/PRStatusBadge';
import PushStatusBadge from '@/components/shared/PushStatusBadge';
import StackRail from '@/components/shared/StackRail';
import { formatRelativeDate } from '@/lib/format';
import type { PullRequest } from '@/lib/queries/prs';
import type { TreeGuides } from '@/lib/stack-grouping';

const repoName = (path: string) => path.split('/').pop();

interface PRCardProps extends TreeGuides {
  pr: PullRequest;
  // How deep in a stack the PR sits; 0 for one that isn't stacked on
  // another PR in the list.
  depth: number;
}

// One row of the PR list. A PR stacked on another in the list follows it,
// indented, with tree lines back to its parent.
export default function PRCard({ pr, depth, guides, hasChildren }: PRCardProps) {
  return (
    <Link
      href={`/prs/${pr.uuid}`}
      className={classes.card}
      style={depth > 0 ? { paddingLeft: `calc(1.25rem + ${depth} * var(--rail-step))` } : undefined}
    >
      {(depth > 0 || hasChildren) && (
        <StackRail depth={depth} guides={guides} hasChildren={hasChildren} />
      )}
      <div className={classes.main}>
        <GitPullRequest size={20} className={classes.icon} />
        <div style={{ minWidth: 0 }}>
          <Text
            component="h3"
            fw={600}
            c="var(--gh-accent-fg)"
            mb={6}
            style={{ overflowWrap: 'anywhere' }}
          >
            {pr.title}
          </Text>
          <Group gap="4px 16px" align="baseline" fz="sm" c="dimmed" className={classes.meta}>
            <Text span ff="monospace" inherit>
              #{pr.uuid}
            </Text>
            <Code className={classes.branch} fz="sm">
              {pr.base_ref} ← {pr.head_ref}
            </Code>
            <span>{repoName(pr.repo_path)}</span>
            {pr.commit_count !== null && (
              <Group component="span" gap={4} title="Commits">
                <GitCommit size={14} />
                {pr.commit_count} {pr.commit_count === 1 ? 'commit' : 'commits'}
              </Group>
            )}
            {pr.push_status && <PushStatusBadge push={pr.push_status} />}
            {pr.unresolved_count > 0 && (
              <Group component="span" gap={4} title="Open conversation threads">
                <MessageSquare size={14} />
                {pr.unresolved_count} open
              </Group>
            )}
          </Group>
        </div>
      </div>
      <div className={classes.status}>
        <PRStatusBadge status={pr.status} size="small" />
        <Text span size="xs" c="dimmed">
          {formatRelativeDate(pr.updated_at)}
        </Text>
      </div>
    </Link>
  );
}
