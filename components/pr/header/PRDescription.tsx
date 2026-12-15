'use client';

import { Pencil } from 'lucide-react';
import { useState } from 'react';

import CollapsibleDescription from './CollapsibleDescription';
import MarkdownEditor from '@/components/shared/markdown/MarkdownEditor';

// The PR description in the header: rendered (and clamped) by default, with an
// Edit button that swaps in a markdown editor. A PR without one gets an "Add
// description" button in the same spot, so there's always a way in.
export default function PRDescription({
  description,
  onSave,
}: {
  description: string;
  onSave: (description: string) => Promise<unknown>;
}) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <div className="pr-description">
        <MarkdownEditor
          initialValue={description}
          subject="the description"
          onSave={async (value) => {
            await onSave(value);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      </div>
    );
  }

  return (
    <div className="pr-description-wrap">
      {description && <CollapsibleDescription description={description} />}
      <button
        type="button"
        className="pr-description-edit"
        onClick={() => setEditing(true)}
        title={description ? 'Edit the description' : 'Add a description'}
      >
        <Pencil size={12} />
        {description ? 'Edit' : 'Add description'}
      </button>
    </div>
  );
}
