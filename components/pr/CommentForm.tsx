'use client';

import type { Dispatch, ReactNode, SetStateAction } from 'react';

import ResolutionModeSelect from './ResolutionModeSelect';
import { submitOnModEnter } from '@/app/prs/[id]/utils';
import AutoGrowTextarea from '@/components/ui/AutoGrowTextarea';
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
    <div className="new-comment-form">
      {label && <div className="comment-range-label">{label}</div>}
      <AutoGrowTextarea
        focused
        placeholder={placeholder}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={submitOnModEnter(onSubmit)}
      />
      <div className="comment-actions">
        <button onClick={onSubmit}>Add Comment</button>
        <ResolutionModeSelect value={resolutionMode} onChange={setResolutionMode} />
        {suggestionLines ? (
          <button
            className="suggest-change-btn"
            onClick={() => setValue((prev) => insertSuggestion(prev, suggestionLines))}
          >
            Insert suggestion
          </button>
        ) : (
          // Wrapped in a span rather than putting title directly on the
          // disabled button - disabled elements don't reliably fire the
          // hover needed to show a native tooltip in every browser.
          <span title={noSuggestionReason}>
            <button className="suggest-change-btn" disabled>
              Insert suggestion
            </button>
          </span>
        )}
        <button className="cancel" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
