import { Button, Group, NativeSelect, TextInput } from '@mantine/core';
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
    <Group gap="xs" wrap="nowrap">
      <TextInput
        flex={1}
        aria-label="Name"
        placeholder="Name"
        value={name}
        onChange={(e) => setName(e.currentTarget.value)}
      />
      <NativeSelect
        aria-label="Kind"
        value={kind}
        onChange={(e) => setKind(e.currentTarget.value as AuthorKind)}
        data={Object.values(AuthorKind)}
      />
      <TextInput
        flex={1}
        aria-label="Email"
        placeholder="Email (optional)"
        value={email}
        onChange={(e) => setEmail(e.currentTarget.value)}
      />
      <Button onClick={addAuthor} loading={addAuthorMutation.isPending}>
        Add Author
      </Button>
    </Group>
  );
}
