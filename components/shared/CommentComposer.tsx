'use client';

import { Textarea } from '@mantine/core';
import type { ReactNode } from 'react';

import { submitOnModEnter } from '@/lib/keyboard';

interface CommentComposerProps {
  // The form's own class, such as new-comment-form or reply-form, which
  // sets its margins and border.
  className: string;
  // Shown above the textarea, such as the line range being commented on.
  label?: ReactNode;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  submitLabel: ReactNode;
  // Adds a Cancel button when given.
  onCancel?: () => void;
  // Focuses the textarea when the form opens. Off for a reply box that is
  // always shown.
  autoFocus?: boolean;
  // The height before the textarea grows to fit its content.
  rows?: number;
  disabled?: boolean;
  // More actions, shown between the submit and Cancel buttons.
  children?: ReactNode;
}

// A textarea with a submit button, for writing a comment, a reply or an
// edit. Cmd+Enter or Ctrl+Enter submits; Enter inserts a newline.
export default function CommentComposer({
  className,
  label,
  placeholder,
  value,
  onChange,
  onSubmit,
  submitLabel,
  onCancel,
  autoFocus = true,
  rows = 3,
  disabled = false,
  children,
}: CommentComposerProps) {
  return (
    <div className={`comment-composer ${className}`}>
      {label && <div className="comment-range-label">{label}</div>}
      <Textarea
        // A new ref callback on each render, so the textarea is focused on
        // every render while autoFocus is on, as soon as a form opens.
        ref={(el) => {
          if (autoFocus) el?.focus();
        }}
        autosize
        minRows={rows}
        mb="xs"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={submitOnModEnter(onSubmit)}
        disabled={disabled}
      />
      <div className="comment-actions">
        <button onClick={onSubmit} disabled={disabled}>
          {submitLabel}
        </button>
        {children}
        {onCancel && (
          <button className="cancel" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
