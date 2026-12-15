import { fn } from 'storybook/test';

import type { CommentDraft } from '@/app/prs/[id]/hooks/useCommentDraft';
import { useCommentDraft } from '@/app/prs/[id]/hooks/useCommentDraft';
import type { ContextLines } from '@/app/prs/[id]/hooks/useContextLines';
import { CommentResolutionMode } from '@/lib/enum';

// The args value of a `draft` prop. A story's render function passes it to
// useStoryDraft, which returns a real useCommentDraft() started from its
// commentingAt, commentingOnCommitMessage and newComment.
export const draftArgs: CommentDraft = {
  commentingAt: null,
  setCommentingAt: fn(),
  commentingOnCommitMessage: false,
  lastClickedLine: null,
  setLastClickedLine: fn(),
  isSelectingComment: false,
  setIsSelectingComment: fn(),
  newComment: '',
  setNewComment: fn(),
  resolutionMode: CommentResolutionMode.Fix,
  setResolutionMode: fn(),
  openLineComment: fn(),
  closeLineComment: fn(),
  openCommitMessageComment: fn(),
  closeCommitMessageComment: fn(),
  reset: fn(),
};

export function useStoryDraft(args: CommentDraft): CommentDraft {
  return useCommentDraft({
    commentingAt: args.commentingAt,
    commentingOnCommitMessage: args.commentingOnCommitMessage,
    newComment: args.newComment,
  });
}

// A ContextLines with nothing expanded or loading.
export function makeContextLines(overrides: Partial<ContextLines> = {}): ContextLines {
  return {
    expandedContext: new Map(),
    loadingContext: new Set(),
    fetchContext: fn(),
    fileLineCount: () => null,
    showsAllLines: () => false,
    showAllLines: fn(),
    ...overrides,
  };
}
