import { GitCommit, Layers } from 'lucide-react';
import type { ReactNode } from 'react';

import type { CommitInfo } from '@/app/prs/[id]/types';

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
// "Cumulative diff" for a comment on the all-commits view.
export default function CommitBadge({
  commitSha,
  commits,
  block = false,
  children,
}: CommitBadgeProps) {
  const Tag = block ? 'div' : 'span';
  const commitAt = commitSha ? commits.find((c) => c.sha === commitSha) : null;
  return (
    <Tag
      className="thread-commit-badge"
      title={
        commitSha
          ? `Commented while viewing ${commitAt?.message ?? commitSha}`
          : 'Commented while viewing the cumulative diff (all commits)'
      }
    >
      {commitSha ? (
        <>
          <GitCommit size={12} />
          <span className="commit-sha">{commitAt?.shortSha ?? commitSha.slice(0, 7)}</span>
          <span className="thread-commit-message">{commitAt?.message ?? 'unknown commit'}</span>
        </>
      ) : (
        <>
          <Layers size={12} />
          Cumulative diff
        </>
      )}
      {children}
    </Tag>
  );
}
