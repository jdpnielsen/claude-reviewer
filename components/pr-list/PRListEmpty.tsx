import { Code, EmptyState } from '@mantine/core';
import { GitPullRequest } from 'lucide-react';

// Shown in place of the PR list when there are no PRs.
export default function PRListEmpty() {
  return (
    <EmptyState
      py={64}
      icon={<GitPullRequest size={48} strokeWidth={1} />}
      title="No pull requests yet"
      description="Create a PR using the CLI:"
    >
      <Code>claude-reviewer create --title &quot;Your PR title&quot;</Code>
    </EmptyState>
  );
}
