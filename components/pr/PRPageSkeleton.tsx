import { Box, Group, Paper, Skeleton, Stack } from '@mantine/core';

interface PRPageSkeletonProps {
  // The Files tab has a sidebar beside its diffs; the other tabs have one
  // column.
  withSidebar?: boolean;
}

// Stands in for the PR page while its data loads. It uses the page's layout
// classes and the heights of PRHeader, the tab bar, PRSidebar and a file
// card, so the page doesn't move when the data replaces it. Its rows wrap on
// a narrow screen, as the page's do.
export default function PRPageSkeleton({ withSidebar = true }: PRPageSkeletonProps) {
  return (
    <main className="container pr-detail" role="status" aria-label="Loading PR">
      <Box mb="md">
        <Skeleton h={25} w={60} mb="md" />
        <Group gap="sm" mb="xs" mih={31}>
          <Skeleton h={24} w={24} circle />
          <Skeleton h={24} w="40%" miw={200} />
          <Group gap="xs" ml="auto">
            {[77, 98, 105, 86].map((w) => (
              <Skeleton key={w} h={30} w={w} />
            ))}
            <Skeleton h={26} w={146} radius="xl" />
          </Group>
        </Group>
        <Skeleton h={26} w={430} maw="100%" />
      </Box>

      <div className="pr-tabbar">
        <div className="pr-tabbar-left">
          <Skeleton h={44} w={478} maw="100%" />
          {withSidebar && <Skeleton h={30} w={400} maw="100%" />}
        </div>
        <Skeleton h={30} w={136} />
      </div>

      <div className={`pr-layout ${withSidebar ? '' : 'single-column'}`}>
        {withSidebar && (
          <div className="pr-sidebar">
            <Skeleton h={194} radius="md" />
          </div>
        )}
        <div className="pr-main">
          <Stack gap="md">
            {[0, 1].map((i) => (
              <Paper key={i} withBorder radius="md" style={{ overflow: 'hidden' }}>
                <Group h={55} px="md" justify="space-between" wrap="nowrap">
                  <Skeleton h={18} w={260} miw={0} style={{ flexShrink: 1 }} />
                  <Skeleton h={30} w={130} />
                </Group>
                <Stack gap={8} p="md">
                  {[70, 55, 85, 40, 65, 75, 50, 60].map((w, j) => (
                    <Skeleton key={j} h={12} w={`${w}%`} />
                  ))}
                </Stack>
              </Paper>
            ))}
          </Stack>
        </div>
      </div>
    </main>
  );
}
