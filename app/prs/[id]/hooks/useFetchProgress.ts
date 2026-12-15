import { nprogress } from '@mantine/nprogress';
import { useEffect } from 'react';

// Shows the bar at the top of the window (NavigationProgress, in
// MantineProviders) while `fetching` is true. It takes no space in the page,
// so a refetch, such as the one on window focus, doesn't move the content.
export function useFetchProgress(fetching: boolean) {
  useEffect(() => {
    if (!fetching) return;
    nprogress.start();
    return () => nprogress.complete();
  }, [fetching]);
}
