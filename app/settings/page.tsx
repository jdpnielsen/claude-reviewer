'use client';

import { useState } from 'react';

import AddAuthorForm from '@/components/settings/AddAuthorForm';
import AuthorRow from '@/components/settings/AuthorRow';
import ColorSchemeSetting from '@/components/settings/ColorSchemeSetting';
import LoadingState from '@/components/shared/ui/LoadingState';
import { useAuthorsQuery } from '@/lib/queries/authors';

export default function SettingsPage() {
  const { data, isLoading, error } = useAuthorsQuery();
  const authors = data?.authors ?? [];
  const gitSuggestion = data?.gitSuggestion ?? null;
  const [editingId, setEditingId] = useState<number | null>(null);

  if (isLoading)
    return (
      <div className="settings-page">
        <LoadingState />
      </div>
    );

  return (
    <div className="settings-page">
      <h1>Settings</h1>
      <section className="authors-section">
        <h2>Authors</h2>
        {error && <p className="error-text">{error.message}</p>}
        <table className="authors-table">
          <thead>
            <tr>
              <th>Kind</th>
              <th>Name</th>
              <th>Email</th>
              <th>Default</th>
              <th aria-label="Actions"></th>
            </tr>
          </thead>
          <tbody>
            {authors.map((author) => (
              <AuthorRow
                key={author.id}
                author={author}
                gitSuggestion={gitSuggestion}
                isEditing={editingId === author.id}
                onEdit={() => setEditingId(author.id)}
                onDoneEditing={() => setEditingId(null)}
              />
            ))}
          </tbody>
        </table>
        <AddAuthorForm />
      </section>
      <ColorSchemeSetting />
    </div>
  );
}
