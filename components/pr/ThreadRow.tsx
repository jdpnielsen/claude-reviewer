'use client';

import { CheckCircle, ChevronDown, ChevronRight, MessageSquare, XCircle } from 'lucide-react';

import AuthorBadge from './AuthorBadge';
import CommentLink from './CommentLink';
import CommentThread from './CommentThread';
import CommitBadge from './CommitBadge';
import { firstLineOf } from './firstLineOf';
import ResolutionModeBadge from './ResolutionModeBadge';
import type { Comment, CommentWithReplies, CommitInfo } from '@/app/prs/[id]/types';
import { CommentTargetType, ReviewAction } from '@/lib/enum';

interface ThreadRowProps {
  prId: string;
  item: CommentWithReplies;
  commits: CommitInfo[];
  isExpanded: boolean;
  onToggle: () => void;
  onJumpToComment: (comment: Comment) => void;
}

// One thread in the Conversation tab: where it was made, with the thread
// itself or a one-line preview below.
export default function ThreadRow({
  prId,
  item,
  commits,
  isExpanded,
  onToggle,
  onJumpToComment,
}: ThreadRowProps) {
  const { comment } = item;
  const isCommitMessage = comment.target_type === CommentTargetType.CommitMessage;
  // A review summary mirrored into a comment (see submitReview's caller) -
  // never file/line- or commit-scoped, so neither the commit badge nor "View
  // in Files" applies to it. review_action says which review produced it;
  // treated as "changes requested" if that's ever missing (shouldn't happen -
  // every review_summary comment is created with one - but that's the more
  // conservative label to fail toward).
  const isReviewSummary = comment.target_type === CommentTargetType.ReviewSummary;
  const isApprovalSummary = isReviewSummary && comment.review_action === ReviewAction.Approve;
  // A plain PR-level comment - only `claude-reviewer mirror` makes these, from
  // a GitHub conversation comment or "Comment" review.
  const isPlainSummary = isReviewSummary && comment.review_action === ReviewAction.Comment;

  return (
    <div className={`thread-row ${comment.resolved ? 'resolved' : ''}`}>
      <div
        className="thread-location"
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
          }
        }}
      >
        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        {isCommitMessage ? (
          <span className="thread-file">Commit message</span>
        ) : isReviewSummary ? (
          <span
            className={`thread-file thread-file-review-summary ${isApprovalSummary ? 'approved' : ''} ${isPlainSummary ? 'comment' : ''}`}
          >
            {isApprovalSummary ? (
              <CheckCircle size={14} />
            ) : isPlainSummary ? (
              <MessageSquare size={14} />
            ) : (
              <XCircle size={14} />
            )}
            {isApprovalSummary ? 'Approved' : isPlainSummary ? 'Comment' : 'Changes requested'}
          </span>
        ) : (
          <>
            <span className="thread-file">{comment.file_path}</span>
            <span className="thread-line">:{comment.line_number}</span>
          </>
        )}
        {!isReviewSummary && <CommitBadge commitSha={comment.commit_sha} commits={commits} />}
        <AuthorBadge comment={comment} />
        <ResolutionModeBadge mode={comment.resolution_mode} />
        {Boolean(comment.resolved) && (
          <span className="thread-resolved-badge">
            <CheckCircle size={12} />
            Resolved
          </span>
        )}
        {!isReviewSummary && (
          <CommentLink prId={prId} comment={comment} onJumpToComment={onJumpToComment}>
            {isCommitMessage ? 'View commit' : 'View in Files'}
          </CommentLink>
        )}
      </div>

      {isExpanded ? (
        <CommentThread item={item} />
      ) : (
        <div className="thread-preview">{firstLineOf(comment.content)}</div>
      )}
    </div>
  );
}
