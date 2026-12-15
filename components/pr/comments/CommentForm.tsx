'use client';

import type { Dispatch, ReactNode, SetStateAction } from 'react';

import InsertSuggestionButton from './InsertSuggestionButton';
import ResolutionModeSelect from './ResolutionModeSelect';
import CommentComposer from '@/components/shared/CommentComposer';
import type { CommentResolutionMode } from '@/lib/enum';
import { insertSuggestion } from '@/lib/suggestions';

interface CommentFormProps {
  // Shown above the textarea, such as the line range being commented on.
  label?: ReactNode;
  placeholder: string;
  value: string;
  setValue: Dispatch<SetStateAction<string>>;
  resolutionMode: CommentResolutionMode;
  setResolutionMode: Dispatch<SetStateAction<CommentResolutionMode>>;
  onSubmit: () => void;
  onCancel: () => void;
  // The lines "Insert suggestion" seeds a ```suggestion fence with, or null
  // when nothing here can take a suggestion.
  suggestionLines: string[] | null;
  // The tooltip on the disabled "Insert suggestion" button, when
  // suggestionLines is null.
  noSuggestionReason?: string;
}

// The form for a new comment, on diff lines or on a commit message.
export default function CommentForm({
  label,
  placeholder,
  value,
  setValue,
  resolutionMode,
  setResolutionMode,
  onSubmit,
  onCancel,
  suggestionLines,
  noSuggestionReason,
}: CommentFormProps) {
  return (
    <CommentComposer
      className="new-comment-form"
      label={label}
      placeholder={placeholder}
      value={value}
      onChange={setValue}
      onSubmit={onSubmit}
      submitLabel="Add Comment"
      onCancel={onCancel}
    >
      <ResolutionModeSelect value={resolutionMode} onChange={setResolutionMode} />
      {suggestionLines ? (
        <InsertSuggestionButton
          onClick={() => setValue((prev) => insertSuggestion(prev, suggestionLines))}
        />
      ) : (
        <InsertSuggestionButton disabledReason={noSuggestionReason ?? ''} />
      )}
    </CommentComposer>
  );
}
