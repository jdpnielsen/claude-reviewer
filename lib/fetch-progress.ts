import { nprogress } from '@mantine/nprogress';
import { useEffect } from 'react';

// The bar is shown only for a request that takes longer than this many
// milliseconds, so quick ones, such as marking a file reviewed, don't make it
// flicker.
const SHOW_AFTER_MS = 200;

// The meta of a mutation that shows its result before the request
// completes, such as adding a comment: MutationProgress (in QueryProvider)
// shows no bar for it.
export const HIDES_PROGRESS = { hidesProgress: true };

// The number of useFetchProgress calls with `fetching` set for longer than
// SHOW_AFTER_MS. There is one bar for the whole window, so it completes only
// when the last of them ends.
let shown = 0;

// Shows the bar at the top of the window (NavigationProgress, in
// MantineProviders) while `fetching` is true. It takes no space in the page,
// so a refetch, such as the one on window focus, doesn't move the content.
export function useFetchProgress(fetching: boolean) {
  useEffect(() => {
    if (!fetching) return;
    let started = false;
    const timer = setTimeout(() => {
      started = true;
      if (shown++ === 0) nprogress.start();
    }, SHOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
      if (started && --shown === 0) nprogress.complete();
    };
  }, [fetching]);
}
