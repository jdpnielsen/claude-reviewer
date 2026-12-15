'use client';

import { Box, Button, Group, Text, Textarea } from '@mantine/core';
import type { ReactNode } from 'react';

import classes from './CommentComposer.module.css';
import { submitOnModEnter } from '@/lib/keyboard';

export type CommentComposerVariant = 'new' | 'reply' | 'edit';

const LABELS: Record<CommentComposerVariant, string> = {
  new: 'New comment',
  reply: 'Reply',
  edit: 'Edit comment',
};

interface CommentComposerProps {
  // new: a boxed form under a code line. reply: a form ruled off below a
  // thread's messages. edit: a form in place of the comment being edited.
  variant: CommentComposerVariant;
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
  // More actions, shown between the submit and Cancel buttons, such as an
  // InsertSuggestionButton.
  children?: ReactNode;
}

// A textarea with a submit button, for writing a comment, a reply or an
// edit. Cmd+Enter or Ctrl+Enter submits; Enter inserts a newline.
export default function CommentComposer({
  variant,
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
    <Box className={classes.root} mod={{ variant }} role="form" aria-label={LABELS[variant]}>
      {label && (
        <Text size="xs" c="dimmed" mb="xs">
          {label}
        </Text>
      )}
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
      <Group gap="xs">
        <Button size="xs" color="green" onClick={onSubmit} disabled={disabled}>
          {submitLabel}
        </Button>
        {children}
        {onCancel && (
          <Button size="xs" variant="default" c="dimmed" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </Group>
    </Box>
  );
}
