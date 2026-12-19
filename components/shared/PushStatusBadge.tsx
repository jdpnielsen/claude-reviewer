import { Group, Tooltip } from '@mantine/core';
import {
  CircleHelp,
  CloudAlert,
  CloudCheck,
  CloudDownload,
  CloudOff,
  CloudUpload,
  GitCompareArrows,
  type LucideIcon,
} from 'lucide-react';

import { PushStatus } from '@/lib/enum';
import { describePushStatus, pushStatusLabel, type PushInfo } from '@/lib/push-status';

const icons: Record<PushStatus, { icon: LucideIcon; color: string }> = {
  [PushStatus.NotPushed]: { icon: CloudOff, color: 'var(--gh-fg-muted)' },
  [PushStatus.RemoteDeleted]: { icon: CloudAlert, color: 'var(--gh-danger-fg)' },
  [PushStatus.InSync]: { icon: CloudCheck, color: 'var(--gh-success-fg)' },
  [PushStatus.Ahead]: { icon: CloudUpload, color: 'var(--gh-attention-fg)' },
  [PushStatus.Behind]: { icon: CloudDownload, color: 'var(--gh-attention-fg)' },
  [PushStatus.Diverged]: { icon: GitCompareArrows, color: 'var(--gh-attention-fg)' },
  [PushStatus.Unknown]: { icon: CircleHelp, color: 'var(--gh-fg-subtle)' },
};

type PushStatusBadgeProps = {
  push: PushInfo;
  size?: number;
};

// How a PR's branch compares with its remote-tracking branch: an icon and a
// few words, with the remote branch and the counts in a tooltip.
export default function PushStatusBadge({ push, size = 14 }: PushStatusBadgeProps) {
  const { icon: Icon, color } = icons[push.status];
  const description = describePushStatus(push);
  return (
    <Tooltip label={description} multiline maw={320} withinPortal>
      <Group
        component="span"
        gap={4}
        wrap="nowrap"
        data-push-status={push.status}
        aria-label={description}
        role="img"
      >
        <Icon size={size} style={{ color, flexShrink: 0 }} aria-hidden="true" />
        <span aria-hidden="true">{pushStatusLabel(push)}</span>
      </Group>
    </Tooltip>
  );
}
