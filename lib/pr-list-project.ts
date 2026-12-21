import { useCallback, useSyncExternalStore } from 'react';

// The localStorage key of the project selected above the PR list.
export const PR_LIST_PROJECT_KEY = 'claude-reviewer-pr-list-project';
// Dispatched on window after setProject writes the key. The 'storage' event
// fires only in other tabs, not in the one that wrote it.
const CHANGE_EVENT = 'claude-reviewer-pr-list-project-change';

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

// The selection when localStorage throws, such as in some private windows. It
// lasts until the page reloads.
let unstoredProject: string | null = null;

function readProject(): string | null {
  try {
    return localStorage.getItem(PR_LIST_PROJECT_KEY);
  } catch {
    return unstoredProject;
  }
}

/**
 * The path of the project selected above the PR list, stored in localStorage,
 * and a function that sets it (null for every project).
 *
 * The path is undefined while the server renders the page and during
 * hydration, when localStorage can't be read, so that the PR list query can
 * wait for it rather than first fetching every project's PRs.
 */
export function usePRListProject(): [string | null | undefined, (project: string | null) => void] {
  const project = useSyncExternalStore<string | null | undefined>(
    subscribe,
    readProject,
    () => undefined,
  );
  const setProject = useCallback((next: string | null) => {
    try {
      if (next === null) localStorage.removeItem(PR_LIST_PROJECT_KEY);
      else localStorage.setItem(PR_LIST_PROJECT_KEY, next);
    } catch {
      unstoredProject = next;
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);
  return [project, setProject];
}
