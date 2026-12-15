'use client';

import { Box, UnstyledButton } from '@mantine/core';
import { CheckCircle, ChevronDown, ChevronRight } from 'lucide-react';
import { useContext, useEffect, useState } from 'react';

import classes from './CollapsibleCommentThread.module.css';
import CommentThread from './CommentThread';
import type { CommentThreadProps } from './CommentThread';
import { firstLineOf } from './firstLineOf';
import { TargetedCommentContext } from './TargetedCommentContext';
import { commentAnchorId } from '@/app/prs/[id]/utils';

// Wraps CommentThread for the two inline contexts (a diff line, a commit
// message) that render it directly rather than through ConversationTab's own
// ThreadRow. Every comment gets the same toggle affordance ThreadRow already
// has - resolved starts collapsed, unresolved starts expanded - so a long
// active discussion can still be tucked away without losing the ability to
// come back to it, not just resolved ones.
export default function CollapsibleCommentThread({ item }: CommentThreadProps) {
  const [toggled, setToggled] = useState(false);
  const { comment } = item;
  const isExpanded = comment.resolved ? toggled : !toggled;
  const isTargeted = useContext(TargetedCommentContext) === comment.uuid;

  // A link to this thread should land on the discussion, not a one-line
  // preview - open it even if it's resolved or was tucked away.
  useEffect(() => {
    if (isTargeted) setToggled(Boolean(comment.resolved));
  }, [isTargeted, comment.resolved]);

  // The inline-comment-collapsed and inline-comment-toggle classes are for
  // the rules in globals.css that fit a thread into a commit's comment list.
  return (
    <Box
      id={commentAnchorId(comment.uuid)}
      className={`inline-comment-collapsed ${classes.root}`}
      data-targeted={isTargeted || undefined}
    >
      <UnstyledButton
        className={`inline-comment-toggle ${classes.toggle}`}
        onClick={() => setToggled((t) => !t)}
        aria-expanded={isExpanded}
      >
        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        {comment.resolved && (
          <CheckCircle size={12} className={classes.resolved} aria-label="Resolved" />
        )}
        <span className={classes.preview}>{firstLineOf(comment.content)}</span>
      </UnstyledButton>
      {isExpanded && <CommentThread item={item} />}
    </Box>
  );
}
