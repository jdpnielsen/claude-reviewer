import { GitCommit, GitPullRequest, MessageSquare } from 'lucide-react';
import Link from 'next/link';

import PRStatusBadge from '@/components/shared/PRStatusBadge';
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
      className="pr-card"
      style={depth > 0 ? { paddingLeft: `calc(1.25rem + ${depth} * var(--rail-step))` } : undefined}
    >
      {(depth > 0 || hasChildren) && (
        <StackRail depth={depth} guides={guides} hasChildren={hasChildren} />
      )}
      <div className="pr-card-main">
        <div className="pr-icon">
          <GitPullRequest size={20} />
        </div>
        <div className="pr-info">
          <h3>{pr.title}</h3>
          <div className="pr-meta">
            <span className="pr-id">#{pr.uuid}</span>
            <span className="pr-branch">
              {pr.base_ref} ← {pr.head_ref}
            </span>
            <span className="pr-repo">{repoName(pr.repo_path)}</span>
            {pr.commit_count !== null && (
              <span className="pr-count" title="Commits">
                <GitCommit size={14} />
                {pr.commit_count} {pr.commit_count === 1 ? 'commit' : 'commits'}
              </span>
            )}
            {pr.unresolved_count > 0 && (
              <span className="pr-count" title="Open conversation threads">
                <MessageSquare size={14} />
                {pr.unresolved_count} open
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="pr-card-status">
        <PRStatusBadge status={pr.status} size="small" />
        <span className="pr-time">{formatRelativeDate(pr.updated_at)}</span>
      </div>
    </Link>
  );
}
