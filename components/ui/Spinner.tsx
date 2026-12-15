import { Loader2 } from 'lucide-react';

// A spinning loader icon, for a button or line whose action is in progress.
export default function Spinner({ size = 14 }: { size?: number }) {
  return <Loader2 size={size} className="spinner" aria-hidden />;
}
