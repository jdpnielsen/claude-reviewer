import type { ReactNode } from 'react';

// Fills the space of a page or panel whose data hasn't loaded yet.
export default function LoadingState({ children = 'Loading...' }: { children?: ReactNode }) {
  return (
    <div className="page-state" role="status">
      {children}
    </div>
  );
}
