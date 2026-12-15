// SQLite's CURRENT_TIMESTAMP stores UTC as "2026-12-15 10:30:00", without a
// zone, and `new Date()` reads that form as local time. parseTimestamp reads
// it as UTC. A string with a zone, such as an optimistic update's
// toISOString(), is passed to `new Date()` unchanged.
export function parseTimestamp(dateStr: string): Date {
  const sqlite = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/;
  return new Date(sqlite.test(dateStr) ? `${dateStr.replace(' ', 'T')}Z` : dateStr);
}

// "5m ago", "3h ago" or "2d ago" within a week, and the date after that.
export function formatRelativeDate(dateStr: string, now: Date = new Date()): string {
  const date = parseTimestamp(dateStr);
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

// "Dec 15, 10:30 AM".
export function formatDateTime(dateStr: string): string {
  return parseTimestamp(dateStr).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
