'use client';

import { useLayoutEffect, useRef } from 'react';
import type { TextareaHTMLAttributes } from 'react';

type AutoGrowTextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value'> & {
  value: string;
  // Focuses the textarea on every render, as the comment forms always have:
  // a form that opens takes the cursor straight away.
  focused?: boolean;
};

// A textarea that grows to fit its content - typed or inserted via "Insert
// suggestion" alike - instead of leaving a multi-line suggestion scrolled
// inside a fixed-height box. useLayoutEffect (not useEffect) so the resize
// happens before paint, with no visible flash at the old height.
export default function AutoGrowTextarea({
  value,
  focused = false,
  ...props
}: AutoGrowTextareaProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      {...props}
      ref={(el) => {
        textareaRef.current = el;
        if (focused) el?.focus();
      }}
      value={value}
    />
  );
}
