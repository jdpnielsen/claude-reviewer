'use client';

import { useEffect, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

import type { CommentingAt, LastClickedLine } from '@/app/prs/[id]/types';
import { CommentResolutionMode } from '@/lib/enum';

// The PR page's one new-comment draft. Only one comment box (on diff lines,
// or on the commit message) is ever drafting at a time - they share the same
// newComment state, so opening a new one always starts from a blank slate and
// closes whichever else was open, rather than leaking an unsubmitted draft
// (text, or a suggestion fence) into an unrelated comment.
export interface CommentDraft {
  // The diff lines being commented on, if any.
  commentingAt: CommentingAt | null;
  setCommentingAt: Dispatch<SetStateAction<CommentingAt | null>>;
  commentingOnCommitMessage: boolean;
  // The row a shift-click or drag extends a range from.
  lastClickedLine: LastClickedLine | null;
  setLastClickedLine: Dispatch<SetStateAction<LastClickedLine | null>>;
  // True from mousedown on a gutter line until mouseup, however far away
  // that lands - suppresses the comment form while true so a drag-select
  // doesn't shift the page layout under the pointer mid-drag (commentingAt
  // itself still updates live, so the range highlight grows as you drag).
  isSelectingComment: boolean;
  setIsSelectingComment: Dispatch<SetStateAction<boolean>>;
  newComment: string;
  setNewComment: Dispatch<SetStateAction<string>>;
  resolutionMode: CommentResolutionMode;
  setResolutionMode: Dispatch<SetStateAction<CommentResolutionMode>>;
  openLineComment: (target: CommentingAt) => void;
  closeLineComment: () => void;
  openCommitMessageComment: () => void;
  closeCommitMessageComment: () => void;
  // Closes every comment box and clears the draft.
  reset: () => void;
}

// The state a draft starts in; the PR page starts with every box closed.
export type InitialCommentDraft = Partial<
  Pick<CommentDraft, 'commentingAt' | 'commentingOnCommitMessage' | 'newComment'>
>;

export function useCommentDraft(initial: InitialCommentDraft = {}): CommentDraft {
  const [commentingAt, setCommentingAt] = useState<CommentingAt | null>(
    initial.commentingAt ?? null,
  );
  const [commentingOnCommitMessage, setCommentingOnCommitMessage] = useState(
    initial.commentingOnCommitMessage ?? false,
  );
  const [lastClickedLine, setLastClickedLine] = useState<LastClickedLine | null>(null);
  const [isSelectingComment, setIsSelectingComment] = useState(false);
  const [newComment, setNewComment] = useState(initial.newComment ?? '');
  const [resolutionMode, setResolutionMode] = useState<CommentResolutionMode>(
    CommentResolutionMode.Fix,
  );

  // Ends a gutter drag-select regardless of where the pointer is released -
  // over a diff line, off the edge of the page, wherever - so
  // isSelectingComment never gets stuck true if the mouseup happens somewhere
  // untracked.
  useEffect(() => {
    const onMouseUp = () => setIsSelectingComment(false);
    window.addEventListener('mouseup', onMouseUp);
    return () => window.removeEventListener('mouseup', onMouseUp);
  }, []);

  const clearText = () => {
    setNewComment('');
    setResolutionMode(CommentResolutionMode.Fix);
  };

  return {
    commentingAt,
    setCommentingAt,
    commentingOnCommitMessage,
    lastClickedLine,
    setLastClickedLine,
    isSelectingComment,
    setIsSelectingComment,
    newComment,
    setNewComment,
    resolutionMode,
    setResolutionMode,
    openLineComment: (target) => {
      const isSameTarget =
        commentingAt?.file === target.file &&
        commentingAt?.startLine === target.startLine &&
        commentingAt?.endLine === target.endLine &&
        commentingAt?.lineType === target.lineType;
      if (!isSameTarget) {
        setCommentingOnCommitMessage(false);
        clearText();
      }
      setCommentingAt(target);
    },
    closeLineComment: () => {
      setCommentingAt(null);
      setLastClickedLine(null);
    },
    openCommitMessageComment: () => {
      setCommentingAt(null);
      clearText();
      setCommentingOnCommitMessage(true);
    },
    closeCommitMessageComment: () => {
      setCommentingOnCommitMessage(false);
      setNewComment('');
    },
    reset: () => {
      setCommentingAt(null);
      setCommentingOnCommitMessage(false);
      setLastClickedLine(null);
      clearText();
    },
  };
}
