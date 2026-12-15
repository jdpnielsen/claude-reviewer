import { Paper, Text } from '@mantine/core';

import { CodeHighlight } from '../../shared/markdown/CodeBlock';
import { getLanguage } from '@/lib/syntax';

// A ```suggestion fence in a comment or reply, highlighted as the file's
// language.
export default function SuggestionBlock({
  lines,
  filePath,
}: {
  lines: string[];
  filePath: string;
}) {
  return (
    <Paper
      component="figure"
      aria-label="Suggested change"
      bg="var(--gh-canvas-subtle)"
      withBorder
      radius="md"
      my="xs"
      mx={0}
      style={{ overflow: 'hidden' }}
    >
      <Text
        component="figcaption"
        size="xs"
        fw={600}
        c="dimmed"
        px="sm"
        py={6}
        bg="var(--gh-surface)"
        style={{ borderBottom: '1px solid var(--gh-border)' }}
      >
        Suggested change
      </Text>
      <CodeHighlight code={lines.join('\n')} language={getLanguage(filePath)} />
    </Paper>
  );
}
