import { GitPullRequest } from 'lucide-react';

// Shown in place of the PR list when there are no PRs.
export default function PRListEmpty() {
  return (
    <div className="empty-state">
      <GitPullRequest size={48} strokeWidth={1} />
      <h2>No pull requests yet</h2>
      <p>Create a PR using the CLI:</p>
      <code>claude-reviewer create --title &quot;Your PR title&quot;</code>
    </div>
  );
}
