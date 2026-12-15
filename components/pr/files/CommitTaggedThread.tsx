'use client';

import CollapsibleCommentThread from '../comments/CollapsibleCommentThread';
import CommentLink from '../comments/CommentLink';
import CommitBadge from '../comments/CommitBadge';
import classes from './CommitTaggedThread.module.css';
import type { Comment, CommentWithReplies, CommitInfo } from '@/app/prs/[id]/types';

interface CommitTaggedThreadProps {
  item: CommentWithReplies;
  commits: CommitInfo[];
  prId: string;
  onJumpToComment: (comment: Comment) => void;
  // matched: shown inline at the line its anchor matched in the cumulative
  // diff. unmatched: listed above the diff, since no line matched.
  placement: 'matched' | 'unmatched';
}

// A comment made against one commit's diff, shown in the cumulative view:
// tagged with that commit, since nothing else on screen says which one, and
// linked to the thread in that commit's own diff.
export default function CommitTaggedThread({
  item,
  commits,
  prId,
  onJumpToComment,
  placement,
}: CommitTaggedThreadProps) {
  return (
    <div className={placement === 'matched' ? classes.matched : classes.unmatched}>
      <CommitBadge commitSha={item.comment.commit_sha} commits={commits} block>
        <CommentLink prId={prId} comment={item.comment} onJumpToComment={onJumpToComment}>
          View in commit
        </CommentLink>
      </CommitBadge>
      <CollapsibleCommentThread item={item} />
    </div>
  );
}
