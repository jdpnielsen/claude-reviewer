import { Badge } from '@mantine/core';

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
  const small = size === 'small';
  return (
    <Badge
      color={color}
      size={small ? 'md' : 'lg'}
      radius="xl"
      tt="none"
      fw={500}
      leftSection={<Icon size={small ? 12 : 14} />}
    >
      {label}
    </Badge>
  );
}
