'use client';

import type { Dispatch, SetStateAction } from 'react';

import CommentForm from '../comments/CommentForm';
import type { CommentingAt } from '@/app/prs/[id]/types';
import type { CommentResolutionMode } from '@/lib/enum';
import { LineType } from '@/lib/enum';

interface NewCommentFormProps {
  commentingAt: CommentingAt;
  newComment: string;
  setNewComment: Dispatch<SetStateAction<string>>;
  resolutionMode: CommentResolutionMode;
  setResolutionMode: Dispatch<SetStateAction<CommentResolutionMode>>;
  addComment: () => void;
  onCancel: () => void;
  seedSuggestionLines: string[];
}

function rangeLabel(at: CommentingAt) {
  if (at.pairedStartLine !== undefined && at.pairedEndLine !== undefined) {
    return `Commenting on lines ${at.pairedStartLine}–${at.pairedEndLine} (removed) and ${at.startLine}–${at.endLine} (added)`;
  }
  if (at.startLine !== at.endLine) return `Commenting on lines ${at.startLine}–${at.endLine}`;
  return undefined;
}

// The form for a new comment on a range of diff lines.
export default function NewCommentForm({
  commentingAt,
  newComment,
  setNewComment,
  resolutionMode,
  setResolutionMode,
  addComment,
  onCancel,
  seedSuggestionLines,
}: NewCommentFormProps) {
  // A suggestion replaces the current file's content, so it can only ever
  // apply to the added side - for a cross-side (paired) comment that's just
  // its New-side range, exactly what seedSuggestionLines already extracts,
  // so no special-casing is needed there. An Old-side-only comment (a plain
  // removed line, no pairing) has no added side to seed at all.
  const canSuggestLines = commentingAt.lineType !== LineType.Old;

  return (
    <CommentForm
      label={rangeLabel(commentingAt)}
      placeholder="Write a comment..."
      value={newComment}
      setValue={setNewComment}
      resolutionMode={resolutionMode}
      setResolutionMode={setResolutionMode}
      onSubmit={addComment}
      onCancel={onCancel}
      suggestionLines={canSuggestLines ? seedSuggestionLines : null}
      noSuggestionReason="Only added lines can have suggestions."
    />
  );
}
