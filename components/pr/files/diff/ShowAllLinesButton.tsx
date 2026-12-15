import { Box, Button } from '@mantine/core';

// Below a diff cut short at MAX_LINES_DEFAULT lines: shows the rest.
export default function ShowAllLinesButton({
  total,
  hidden,
  onClick,
}: {
  total: number;
  hidden: number;
  onClick: () => void;
}) {
  return (
    <Box
      ta="center"
      p="md"
      bg="var(--gh-canvas-subtle)"
      style={{ borderTop: '1px solid var(--gh-border)' }}
    >
      <Button variant="default" c="var(--gh-accent-fg)" onClick={onClick}>
        Show all {total} lines ({hidden} more)
      </Button>
    </Box>
  );
}
