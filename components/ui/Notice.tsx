import type { ReactNode } from 'react';

interface NoticeProps {
  // warning: amber, for a one-off event the user can acknowledge.
  // danger: red, for a standing condition of the PR.
  tone: 'warning' | 'danger';
  children: ReactNode;
  // Shows a dismiss button when given.
  onDismiss?: () => void;
}

// A banner across the top of a page.
export default function Notice({ tone, children, onDismiss }: NoticeProps) {
  return (
    <div className={tone === 'warning' ? 'commit-notice' : 'repo-gone-notice'} role="status">
      <span>{children}</span>
      {onDismiss && (
        <button
          type="button"
          className="commit-notice-dismiss"
          aria-label="Dismiss"
          onClick={onDismiss}
        >
          &times;
        </button>
      )}
    </div>
  );
}
