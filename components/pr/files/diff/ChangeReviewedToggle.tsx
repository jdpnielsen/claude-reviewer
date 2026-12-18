import { Check, X } from 'lucide-react';

// The control on the first row of one change in a file's diff (see
// diffChanges): marks the change reviewed, or unmarks it. It shows while the
// pointer is over the change's rows (.change-hovered) or it has focus; a
// reviewed change keeps a check mark in its place. A reviewed change stays
// reviewed while it is the same in later revisions of the PR.
export default function ChangeReviewedToggle({
  isReviewed,
  onToggle,
}: {
  isReviewed: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="change-reviewed">
      {isReviewed && (
        <span className="change-reviewed-mark" aria-hidden>
          <Check size={12} />
        </span>
      )}
      <button
        type="button"
        className="change-reviewed-btn"
        onClick={onToggle}
        title={
          isReviewed
            ? 'Unmark this change reviewed'
            : 'Mark this change reviewed; it stays reviewed until a later revision changes it'
        }
      >
        {isReviewed ? (
          <>
            <X size={12} /> Unmark reviewed
          </>
        ) : (
          <>
            <Check size={12} /> Mark reviewed
          </>
        )}
      </button>
    </div>
  );
}
