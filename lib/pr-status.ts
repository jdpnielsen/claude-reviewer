import { CheckCircle, Clock, GitMerge, XCircle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import type { PullRequestStatus } from '@/lib/enum';

// GitHub-style icon, colour and label for each PR status.
export const statusConfig: Record<
  PullRequestStatus,
  { icon: LucideIcon; color: string; label: string }
> = {
  pending: { icon: Clock, color: '#d29922', label: 'Pending Review' },
  approved: { icon: CheckCircle, color: '#238636', label: 'Approved' },
  changes_requested: { icon: XCircle, color: '#da3633', label: 'Changes Requested' },
  merged: { icon: GitMerge, color: '#8250df', label: 'Merged' },
  closed: { icon: XCircle, color: '#6e7681', label: 'Closed' },
};
