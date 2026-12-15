import { MoreHorizontal, Plus } from 'lucide-react';

// Fetches `step` more unchanged lines above or below a hunk.
export default function ExpandContextButton({
  direction,
  step,
  loading,
  onClick,
}: {
  direction: 'up' | 'down';
  step: number;
  loading: boolean;
  onClick: () => void;
}) {
  return (
    <div className="expand-context-divider inside-hunk">
      <button
        className={`expand-context-btn expand-${direction}`}
        onClick={onClick}
        title={`Show ${step} more lines ${direction === 'up' ? 'above' : 'below'}`}
      >
        {loading ? <MoreHorizontal size={10} /> : <Plus size={10} />}
      </button>
    </div>
  );
}
