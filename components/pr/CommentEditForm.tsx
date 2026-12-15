'use client';

import type { Dispatch, SetStateAction } from 'react';

import type { EditingComment } from '@/app/prs/[id]/types';
import { submitOnModEnter } from '@/app/prs/[id]/utils';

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
    <div className="edit-comment-form">
      <textarea
        ref={(el) => el?.focus()}
        value={editing.content}
        onChange={(e) => setEditing({ ...editing, content: e.target.value })}
        onKeyDown={submitOnModEnter(save)}
        rows={3}
      />
      <div className="comment-actions">
        <button onClick={save}>Save</button>
        <button className="cancel" onClick={() => setEditing(null)}>
          Cancel
        </button>
      </div>
    </div>
  );
}
