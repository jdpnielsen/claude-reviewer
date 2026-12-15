import type { ReactNode } from 'react';

// Fills the space of a page or panel whose data failed to load.
export default function ErrorState({ children }: { children: ReactNode }) {
  return (
    <div className="page-state page-state--error" role="alert">
      {children}
    </div>
  );
}
