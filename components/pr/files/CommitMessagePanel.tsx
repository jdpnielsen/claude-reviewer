'use client';

import { GitCommit, MessageSquarePlus } from 'lucide-react';

import CollapsibleCommentThread from '../comments/CollapsibleCommentThread';
import CommentForm from '../comments/CommentForm';
import AbsorbedCommits from './AbsorbedCommits';
import ReviewedToggle from './ReviewedToggle';
import type { CommentDraft } from '@/app/prs/[id]/hooks/useCommentDraft';
import type { CommentWithReplies, CommitInfo, ReviewedVia } from '@/app/prs/[id]/types';
import { commitFullMessage } from '@/app/prs/[id]/utils';
import CopyableText from '@/components/shared/ui/CopyableText';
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
    <div className="commit-message-panel">
      <div className="commit-message-header">
        <div className="commit-message-meta">
          <GitCommit size={14} />
          <CopyableText text={commit.sha} className="commit-sha" title="Copy full SHA">
            {commit.shortSha}
          </CopyableText>
          <span>{commit.author}</span>
        </div>
        <ReviewedToggle
          subject="message"
          isReviewed={isMessageReviewed}
          via={messageReviewedVia}
          onToggle={toggleMessageReviewed}
        />
      </div>
      <pre className="commit-message-body">{fullMessage}</pre>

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
        <button className="commit-message-comment-btn" onClick={draft.openCommitMessageComment}>
          <MessageSquarePlus size={14} />
          Comment on commit message
        </button>
      )}
    </div>
  );
}
