'use client';

import { Stack, Switch, Title } from '@mantine/core';

import { useHideResolvedComments } from '@/lib/hide-resolved-comments';

export default function CommentsSetting() {
  const [hideResolved, setHideResolved] = useHideResolvedComments();

  return (
    <Stack gap="xs" component="section" mt="xl">
      <Title order={2} size="h3">
        Comments
      </Title>
      <Switch
        label="Hide resolved comments in the Files tab"
        description="The Conversation tab still lists them, and a link to one still opens it."
        checked={hideResolved}
        onChange={(event) => setHideResolved(event.currentTarget.checked)}
      />
    </Stack>
  );
}
