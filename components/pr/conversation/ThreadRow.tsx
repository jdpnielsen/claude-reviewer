'use client';

import { Badge, Group, Paper, Text } from '@mantine/core';
import { CheckCircle, MessageSquare, XCircle } from 'lucide-react';

import AuthorBadge from '../comments/AuthorBadge';
import CommentLink from '../comments/CommentLink';
import CommentThread from '../comments/CommentThread';
import CommitBadge from '../comments/CommitBadge';
import { firstLineOf } from '../comments/firstLineOf';
import ResolutionModeBadge from '../comments/ResolutionModeBadge';
import classes from './ThreadRow.module.css';
import type { Comment, CommentWithReplies, CommitInfo } from '@/app/prs/[id]/types';
import DisclosureRow from '@/components/shared/ui/DisclosureRow';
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

  const summaryColor = isApprovalSummary
    ? 'var(--gh-success-fg)'
    : isPlainSummary
      ? 'dimmed'
      : 'var(--gh-danger-fg)';

  return (
    <Paper
      className={classes.row}
      withBorder
      radius="md"
      data-resolved={comment.resolved || undefined}
    >
      <DisclosureRow className={classes.location} expanded={isExpanded} onToggle={onToggle}>
        {isCommitMessage ? (
          <Text span ff="monospace" fz="sm">
            Commit message
          </Text>
        ) : isReviewSummary ? (
          <Group component="span" gap={6} wrap="nowrap" c={summaryColor} fz="sm" fw={500}>
            {isApprovalSummary ? (
              <CheckCircle size={14} />
            ) : isPlainSummary ? (
              <MessageSquare size={14} />
            ) : (
              <XCircle size={14} />
            )}
            {isApprovalSummary ? 'Approved' : isPlainSummary ? 'Comment' : 'Changes requested'}
          </Group>
        ) : (
          <Text span ff="monospace" fz="sm">
            {comment.file_path}
            <Text span inherit fz="xs" c="dimmed">
              :{comment.line_number}
            </Text>
          </Text>
        )}
        {!isReviewSummary && <CommitBadge commitSha={comment.commit_sha} commits={commits} />}
        <AuthorBadge comment={comment} />
        <ResolutionModeBadge mode={comment.resolution_mode} />
        {Boolean(comment.resolved) && (
          <Badge
            size="sm"
            variant="light"
            color="green"
            radius="xl"
            tt="none"
            leftSection={<CheckCircle size={12} />}
          >
            Resolved
          </Badge>
        )}
        {!isReviewSummary && (
          <CommentLink prId={prId} comment={comment} onJumpToComment={onJumpToComment}>
            {isCommitMessage ? 'View commit' : 'View in Files'}
          </CommentLink>
        )}
      </DisclosureRow>

      {isExpanded ? (
        <CommentThread item={item} />
      ) : (
        <Text px="sm" py={10} fz="sm" c="dimmed" truncate>
          {firstLineOf(comment.content)}
        </Text>
      )}
    </Paper>
  );
}
