'use client';

import { CopyButton, UnstyledButton } from '@mantine/core';
import { Check, Copy } from 'lucide-react';

interface CopyableTextProps {
  // What lands on the clipboard - can differ from what's shown, e.g. a full
  // SHA behind its short form.
  text: string;
  children: React.ReactNode;
  className?: string;
  title?: string;
}

// Inline text that copies `text` when clicked. A copy icon appears on hover
// so the affordance doesn't clutter the line until it's wanted, and swaps to
// a check for 1.5s once the clipboard write succeeds. CopyButton leaves
// `copied` false when the write is rejected, outside a secure context or
// without clipboard permission.
export default function CopyableText({ text, children, className, title }: CopyableTextProps) {
  return (
    <CopyButton value={text} timeout={1500}>
      {({ copied, copy }) => (
        <UnstyledButton
          className={`copyable-text ${copied ? 'copied' : ''} ${className ?? ''}`}
          onClick={copy}
          title={title ?? `Copy ${text}`}
        >
          {children}
          {copied ? (
            <Check size={12} className="copyable-text-icon" aria-label="Copied" />
          ) : (
            <Copy size={12} className="copyable-text-icon" aria-hidden />
          )}
        </UnstyledButton>
      )}
    </CopyButton>
  );
}
