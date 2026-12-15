import { Pencil, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { useConfirm } from '@/components/shared/ui/ConfirmDialog';
import { AuthorKind } from '@/lib/enum';
import {
  useDeleteAuthorMutation,
  useMakeDefaultAuthorMutation,
  useUpdateAuthorMutation,
  type Author,
  type GitSuggestion,
} from '@/lib/queries/authors';

interface AuthorRowProps {
  author: Author;
  gitSuggestion: GitSuggestion | null;
  isEditing: boolean;
  onEdit: () => void;
  onDoneEditing: () => void;
}

// One row of the authors table on the settings page. Only one row is edited
// at a time, so the page passes which one in isEditing.
export default function AuthorRow({
  author,
  gitSuggestion,
  isEditing,
  onEdit,
  onDoneEditing,
}: AuthorRowProps) {
  const confirm = useConfirm();
  const updateAuthor = useUpdateAuthorMutation();
  const deleteAuthorMutation = useDeleteAuthorMutation();
  const makeDefaultMutation = useMakeDefaultAuthorMutation();

  const [editName, setEditName] = useState(author.name);
  const [editEmail, setEditEmail] = useState(author.email || '');

  const isDefault =
    author.kind === AuthorKind.Human ? author.isDefaultHuman : author.isDefaultAgent;
  // Offer the git config identity for the default human when it differs.
  const showGitHint =
    isDefault &&
    author.kind === AuthorKind.Human &&
    gitSuggestion &&
    (gitSuggestion.name !== author.name || (gitSuggestion.email || null) !== author.email);

  const startEdit = () => {
    setEditName(author.name);
    setEditEmail(author.email || '');
    onEdit();
  };

  const applyGitSuggestion = () => {
    if (!gitSuggestion) return;
    setEditName(gitSuggestion.name || '');
    setEditEmail(gitSuggestion.email || '');
  };

  const saveEdit = () => {
    updateAuthor.mutate(
      { id: author.id, name: editName.trim(), email: editEmail.trim() || null },
      {
        onSuccess: onDoneEditing,
        onError: (e) => alert(e.message),
      },
    );
  };

  const deleteAuthor = async () => {
    if (!(await confirm('Delete this author?'))) return;
    deleteAuthorMutation.mutate(author.id, { onError: (e) => alert(e.message) });
  };

  const makeDefault = () => {
    makeDefaultMutation.mutate(author.id, { onError: (e) => alert(e.message) });
  };

  return (
    <tr>
      <td>{author.kind}</td>
      <td>
        {isEditing ? (
          <input value={editName} onChange={(e) => setEditName(e.target.value)} />
        ) : (
          author.name
        )}
      </td>
      <td>
        {isEditing ? (
          <input value={editEmail} onChange={(e) => setEditEmail(e.target.value)} />
        ) : (
          author.email || <span className="dim">-</span>
        )}
      </td>
      <td>{isDefault && <span className="default-badge">default</span>}</td>
      <td className="actions-cell">
        {isEditing ? (
          <>
            {showGitHint && (
              <button onClick={applyGitSuggestion} className="hint-btn">
                git config says &quot;{gitSuggestion?.name}&quot; - use this?
              </button>
            )}
            <button onClick={saveEdit}>Save</button>
            <button onClick={onDoneEditing} className="cancel">
              Cancel
            </button>
          </>
        ) : (
          <>
            <button onClick={startEdit} title="Edit">
              <Pencil size={14} />
            </button>
            {!isDefault && (
              <button onClick={makeDefault} title="Make default">
                <Star size={14} />
              </button>
            )}
            <button onClick={deleteAuthor} className="delete-btn" title="Delete">
              <Trash2 size={14} />
            </button>
          </>
        )}
      </td>
    </tr>
  );
}
