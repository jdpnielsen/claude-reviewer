'use client';

import { Button, Group, Paper, Text } from '@mantine/core';
import { GitCommit, MessageSquarePlus } from 'lucide-react';

import CollapsibleCommentThread from '../comments/CollapsibleCommentThread';
import CommentForm from '../comments/CommentForm';
import AbsorbedCommits from './AbsorbedCommits';
import classes from './CommitMessagePanel.module.css';
import ReviewedToggle from './ReviewedToggle';
import type { CommentDraft } from '@/app/prs/[id]/hooks/useCommentDraft';
import type { CommentWithReplies, CommitInfo } from '@/app/prs/[id]/types';
import { commitFullMessage } from '@/app/prs/[id]/utils';
import CopyableText from '@/components/shared/ui/CopyableText';
import type { ReviewedVia } from '@/lib/enum';
import type { AbsorbedCommit } from '@/lib/git';

interface CommitMessagePanelProps {
  commit: CommitInfo;
  comments: CommentWithReplies[];
  isMessageReviewed: boolean;
  // See ReviewedMark.via.
  messageReviewedVia?: ReviewedVia;
  toggleMessageReviewed: () => void;
  // The page's one comment draft - see useCommentDraft.
  draft: CommentDraft;
  addComment: () => void;
  // For a commit in the autosquash preview: the commits folded into it, and
  // whether git would stop to have this message edited (see SquashedCommit).
  absorbed?: AbsorbedCommit[];
  messageNeedsEdit?: boolean;
}

// The displayed commit's message above its diff, with its own reviewed mark
// and comments.
export default function CommitMessagePanel({
  commit,
  comments,
  isMessageReviewed,
  messageReviewedVia,
  toggleMessageReviewed,
  draft,
  addComment,
  absorbed = [],
  messageNeedsEdit = false,
}: CommitMessagePanelProps) {
  const fullMessage = commitFullMessage(commit);

  return (
    <Paper
      className={classes.panel}
      withBorder
      radius="md"
      mb="md"
      px="md"
      py="sm"
      bg="var(--gh-canvas)"
    >
      <Group justify="space-between" gap="xs" c="dimmed" fz="xs" mb="xs">
        <Group gap="xs" wrap="nowrap" miw={0}>
          <GitCommit size={14} />
          <Text span ff="monospace" inherit>
            <CopyableText text={commit.sha} title="Copy full SHA">
              {commit.shortSha}
            </CopyableText>
          </Text>
          <span>{commit.author}</span>
        </Group>
        <ReviewedToggle
          subject="message"
          isReviewed={isMessageReviewed}
          via={messageReviewedVia}
          onToggle={toggleMessageReviewed}
        />
      </Group>
      <Text
        component="pre"
        ff="monospace"
        fz="sm"
        m={0}
        mb="xs"
        style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
      >
        {fullMessage}
      </Text>

      <AbsorbedCommits absorbed={absorbed} messageNeedsEdit={messageNeedsEdit} />

      {comments.map((item) => (
        <CollapsibleCommentThread key={item.comment.uuid} item={item} />
      ))}

      {draft.commentingOnCommitMessage ? (
        <CommentForm
          placeholder="Comment on this commit message..."
          value={draft.newComment}
          setValue={draft.setNewComment}
          resolutionMode={draft.resolutionMode}
          setResolutionMode={draft.setResolutionMode}
          onSubmit={addComment}
          onCancel={draft.closeCommitMessageComment}
          suggestionLines={fullMessage.split('\n')}
        />
      ) : (
        <Button
          size="xs"
          variant="default"
          c="dimmed"
          leftSection={<MessageSquarePlus size={14} />}
          onClick={draft.openCommitMessageComment}
        >
          Comment on commit message
        </Button>
      )}
    </Paper>
  );
}
