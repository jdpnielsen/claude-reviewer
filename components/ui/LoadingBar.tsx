import type { ReactNode } from 'react';

import Spinner from './Spinner';

// A thin strip with a spinner, shown above content that is being replaced.
export default function LoadingBar({ children }: { children: ReactNode }) {
  return (
    <div className="loading-bar">
      <Spinner />
      {children}
    </div>
  );
}
