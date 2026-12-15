'use client';

import {
  SegmentedControl,
  Stack,
  Text,
  Title,
  useMantineColorScheme,
  type MantineColorScheme,
} from '@mantine/core';

const OPTIONS: { value: MantineColorScheme; label: string }[] = [
  { value: 'auto', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

// Picks the color scheme: the OS's, which is the default, or always light or
// dark. Mantine stores the choice in localStorage, and ColorSchemeScript in
// app/layout.tsx reads it before the page paints.
export default function ColorSchemeSetting() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();

  return (
    <Stack gap="xs" component="section" mt="xl">
      <Title order={2} size="h3">
        Appearance
      </Title>
      <Text size="sm" c="dimmed">
        System follows your operating system&apos;s light or dark setting.
      </Text>
      <SegmentedControl
        aria-label="Color scheme"
        w="fit-content"
        value={colorScheme}
        onChange={(value) => setColorScheme(value as MantineColorScheme)}
        data={OPTIONS}
      />
    </Stack>
  );
}
