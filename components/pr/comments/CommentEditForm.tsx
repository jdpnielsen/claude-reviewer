'use client';

import type { Dispatch, SetStateAction } from 'react';

import InsertSuggestionButton from './InsertSuggestionButton';
import ResolutionModeSelect from './ResolutionModeSelect';
import type { EditingComment } from '@/app/prs/[id]/types';
import CommentComposer from '@/components/shared/CommentComposer';

// Edits a comment's or a reply's text in place, and a comment's resolution
// mode. A comment's mode is in `editing.resolutionMode`; a reply has none.
export default function CommentEditForm({
  editing,
  setEditing,
  save,
  onInsertSuggestion,
}: {
  editing: EditingComment;
  setEditing: Dispatch<SetStateAction<EditingComment | null>>;
  save: () => void;
  // Inserts a ```suggestion fence into the text. Unset where a suggestion
  // isn't allowed on the thread's comment (see canSuggestOn).
  onInsertSuggestion?: () => void;
}) {
  const { resolutionMode } = editing;
  return (
    <CommentComposer
      variant="edit"
      value={editing.content}
      onChange={(content) => setEditing({ ...editing, content })}
      onSubmit={save}
      submitLabel="Save"
      onCancel={() => setEditing(null)}
      rows={3}
    >
      {resolutionMode && (
        <ResolutionModeSelect
          value={resolutionMode}
          onChange={(mode) => setEditing({ ...editing, resolutionMode: mode })}
        />
      )}
      {onInsertSuggestion && <InsertSuggestionButton onClick={onInsertSuggestion} />}
    </CommentComposer>
  );
}
