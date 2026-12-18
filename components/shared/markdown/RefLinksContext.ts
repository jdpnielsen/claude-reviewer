import { createContext } from 'react';

import type { RefResolver } from '@/lib/github-refs';

export type RefLinks = {
  // Used by MarkdownContent's githubRefs to link references in prose.
  resolveRef: RefResolver;
  // Called on a plain click of a link to a comment thread on this page,
  // which then scrolls to it, as CommentLink's onJumpToComment does.
  onJumpToComment: (commentUuid: string) => void;
};

// Provided by the PR page. Without it, MarkdownContent links no references.
export const RefLinksContext = createContext<RefLinks | null>(null);
