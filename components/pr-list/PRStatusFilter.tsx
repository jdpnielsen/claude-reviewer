import { Filter } from 'lucide-react';

// 'default' and 'all' aren't statuses: 'default' lists every PR but closed
// ones, 'all' lists every PR - see usePRsQuery.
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
    <div className="filter-bar">
      <Filter size={16} />
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {PR_STATUS_FILTERS.map((f) => (
          <option key={f.value} value={f.value}>
            {f.label}
          </option>
        ))}
      </select>
    </div>
  );
}
