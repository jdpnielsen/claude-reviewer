'use client';

import type { Dispatch, SetStateAction } from 'react';

import type { EditingComment } from '@/app/prs/[id]/types';
import CommentComposer from '@/components/shared/CommentComposer';

// Edits a comment's or a reply's text in place.
export default function CommentEditForm({
  editing,
  setEditing,
  save,
}: {
  editing: EditingComment;
  setEditing: Dispatch<SetStateAction<EditingComment | null>>;
  save: () => void;
}) {
  return (
    <CommentComposer
      className="edit-comment-form"
      value={editing.content}
      onChange={(content) => setEditing({ ...editing, content })}
      onSubmit={save}
      submitLabel="Save"
      onCancel={() => setEditing(null)}
      rows={3}
    />
  );
}
