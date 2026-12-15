import { GitPullRequest } from 'lucide-react';

import EmptyState from '@/components/shared/ui/EmptyState';

// Shown in place of the PR list when there are no PRs.
export default function PRListEmpty() {
  return (
    <EmptyState icon={GitPullRequest} title="No pull requests yet">
      <p>Create a PR using the CLI:</p>
      <code>claude-reviewer create --title &quot;Your PR title&quot;</code>
    </EmptyState>
  );
}
