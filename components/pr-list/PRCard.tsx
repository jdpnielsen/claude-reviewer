import {
  CheckCircle,
  Clock,
  GitCommit,
  GitMerge,
  GitPullRequest,
  MessageSquare,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';

import StackRail from '@/components/StackRail';
import type { PullRequestStatus } from '@/lib/enum';
import type { PullRequest } from '@/lib/queries/prs';
import type { TreeGuides } from '@/lib/stack-grouping';

// GitHub-style status colors
const statusConfig: Record<
  PullRequestStatus,
  { icon: typeof Clock; color: string; label: string }
> = {
  pending: { icon: Clock, color: '#d29922', label: 'Pending Review' },
  approved: { icon: CheckCircle, color: '#238636', label: 'Approved' },
  changes_requested: { icon: XCircle, color: '#da3633', label: 'Changes Requested' },
  merged: { icon: GitMerge, color: '#8250df', label: 'Merged' },
  closed: { icon: XCircle, color: '#6e7681', label: 'Closed' },
};

// "5m ago", "3h ago" or "2d ago" within a week, and the date after that.
export function formatRelativeDate(dateStr: string, now: Date = new Date()): string {
  const date = new Date(dateStr);
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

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
  const config = statusConfig[pr.status];
  const StatusIcon = config.icon;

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
        <span className="status-badge" style={{ backgroundColor: config.color }}>
          <StatusIcon size={14} />
          {config.label}
        </span>
        <span className="pr-time">{formatRelativeDate(pr.updated_at)}</span>
      </div>
    </Link>
  );
}
