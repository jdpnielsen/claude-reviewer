import { Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';

// A thin strip with a spinner, shown above content that is being replaced.
export default function LoadingBar({ children }: { children: ReactNode }) {
  return (
    <div className="loading-bar">
      <Loader2 size={14} className="animate-spin" />
      {children}
    </div>
  );
}
