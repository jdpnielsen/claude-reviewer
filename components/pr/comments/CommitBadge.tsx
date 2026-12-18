import { Code, Group, Text } from '@mantine/core';
import { GitCommit, Layers } from 'lucide-react';
import type { ReactNode } from 'react';

import type { CommitInfo } from '@/app/prs/[id]/types';
import { shortSha } from '@/lib/short-sha';

interface CommitBadgeProps {
  // The commit a comment was made against; null for the cumulative diff.
  commitSha: string | null;
  // Where to look up that commit's short SHA and message.
  commits: CommitInfo[];
  // Renders a div instead of a span, for a badge on its own row.
  block?: boolean;
  children?: ReactNode;
}

// The commit a comment was made while viewing: its short SHA and subject, or
// "Cumulative diff" for a comment on the all-commits view. The
// thread-commit-badge class is for the rules in globals.css that lay it out
// above a thread on the Files tab.
export default function CommitBadge({
  commitSha,
  commits,
  block = false,
  children,
}: CommitBadgeProps) {
  const commitAt = commitSha ? commits.find((c) => c.sha === commitSha) : null;
  return (
    <Group
      component={block ? 'div' : 'span'}
      className="thread-commit-badge"
      gap={6}
      wrap="nowrap"
      miw={0}
      c="dimmed"
      fz="xs"
      title={
        commitSha
          ? `Commented while viewing ${commitAt?.message ?? commitSha}`
          : 'Commented while viewing the cumulative diff (all commits)'
      }
    >
      {commitSha ? (
        <>
          <GitCommit size={12} />
          <Code fz="xs">{commitAt?.shortSha ?? shortSha(commitSha)}</Code>
          <Text span inherit ff="monospace" truncate maw="88ch">
            {commitAt?.message ?? 'unknown commit'}
          </Text>
        </>
      ) : (
        <>
          <Layers size={12} />
          Cumulative diff
        </>
      )}
      {children}
    </Group>
  );
}
