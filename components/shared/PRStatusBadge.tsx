import type { PullRequestStatus } from '@/lib/enum';
import { statusConfig } from '@/lib/pr-status';

interface PRStatusBadgeProps {
  status: PullRequestStatus;
  // small: the PR list's rows. default: the PR page's header.
  size?: 'default' | 'small';
}

// A PR's status as a coloured pill with its icon and label.
export default function PRStatusBadge({ status, size = 'default' }: PRStatusBadgeProps) {
  const { icon: Icon, color, label } = statusConfig[status];
  return (
    <span
      className={`status-badge${size === 'small' ? ' status-badge--small' : ''}`}
      style={{ backgroundColor: color }}
    >
      <Icon size={14} />
      {label}
    </span>
  );
}
