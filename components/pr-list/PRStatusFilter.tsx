import { Select } from '@mantine/core';
import { Filter } from 'lucide-react';

// 'default' and 'all' aren't statuses: 'default' lists every PR but merged
// and closed ones, 'all' lists every PR - see usePRsQuery.
export const PR_STATUS_FILTERS = [
  { value: 'default', label: 'Default' },
  { value: 'all', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'changes_requested', label: 'Changes Requested' },
  { value: 'approved', label: 'Approved' },
  { value: 'merged', label: 'Merged' },
  { value: 'closed', label: 'Closed' },
];

// The status dropdown above the PR list.
export default function PRStatusFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Select
      aria-label="Status"
      data={PR_STATUS_FILTERS}
      value={value}
      onChange={(next) => next && onChange(next)}
      allowDeselect={false}
      leftSection={<Filter size={16} />}
      w={220}
    />
  );
}
