import { useState } from 'react';

import { AuthorKind } from '@/lib/enum';
import { useAddAuthorMutation } from '@/lib/queries/authors';

// The row of inputs under the authors table that adds an author.
export default function AddAuthorForm() {
  const addAuthorMutation = useAddAuthorMutation();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<AuthorKind>(AuthorKind.Human);
  const [email, setEmail] = useState('');

  const addAuthor = () => {
    if (!name.trim()) return;
    addAuthorMutation.mutate(
      { name: name.trim(), kind, email: email.trim() || null },
      {
        onSuccess: () => {
          setName('');
          setEmail('');
        },
        onError: (e) => alert(e.message),
      },
    );
  };

  return (
    <div className="add-author-form">
      <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
      <select value={kind} onChange={(e) => setKind(e.target.value as AuthorKind)}>
        <option value="human">human</option>
        <option value="agent">agent</option>
      </select>
      <input
        placeholder="Email (optional)"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <button onClick={addAuthor} className="primary">
        Add Author
      </button>
    </div>
  );
}
