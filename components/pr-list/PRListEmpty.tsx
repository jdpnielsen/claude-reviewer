import { Code, EmptyState } from '@mantine/core';
import { GitPullRequest } from 'lucide-react';

// Shown in place of the PR list when it is empty. `filtered` is set when PRs
// exist but the status and project filters exclude all of them.
export default function PRListEmpty({ filtered = false }: { filtered?: boolean }) {
  if (filtered) {
    return (
      <EmptyState
        py={64}
        icon={<GitPullRequest size={48} strokeWidth={1} />}
        title="No matching pull requests"
        description="No pull request matches the selected status and project."
      />
    );
  }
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
