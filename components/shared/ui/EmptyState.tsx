import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon: LucideIcon;
  title?: string;
  children?: ReactNode;
}

// Fills the space of a page or panel that has nothing to list or show.
export default function EmptyState({ icon: Icon, title, children }: EmptyStateProps) {
  return (
    <div className="page-state empty-state">
      <Icon size={48} strokeWidth={1} className="empty-state__icon" />
      {title && <h2 className="empty-state__title">{title}</h2>}
      {children}
    </div>
  );
}
