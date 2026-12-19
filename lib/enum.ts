export const AuthorKind = {
  Human: 'human',
  Agent: 'agent',
} as const;
export type AuthorKind = (typeof AuthorKind)[keyof typeof AuthorKind];

export const PullRequestStatus = {
  Pending: 'pending',
  Approved: 'approved',
  ChangesRequested: 'changes_requested',
  Merged: 'merged',
  Closed: 'closed',
} as const;
export type PullRequestStatus = (typeof PullRequestStatus)[keyof typeof PullRequestStatus];

export const ConversationStatus = {
  Active: 'active',
  Orphaned: 'orphaned',
  Resolved: 'resolved',
} as const;
export type ConversationStatus = (typeof ConversationStatus)[keyof typeof ConversationStatus];

export const LineType = {
  Old: 'old',
  New: 'new',
  Context: 'context',
} as const;
export type LineType = (typeof LineType)[keyof typeof LineType];

export const CommentTargetType = {
  Line: 'line',
  CommitMessage: 'commit_message',
  // A "Request Changes" review's summary, mirrored into a real comment so it
  // shows up in the Conversation tab and can be resolved/replied to like any
  // other thread - see submitReview's caller in app/api/prs/[id]/review.
  ReviewSummary: 'review_summary',
} as const;
export type CommentTargetType = (typeof CommentTargetType)[keyof typeof CommentTargetType];

// How the commenter expects their feedback to be handled - set once when the
// comment is written, since that's when the reviewer actually knows which of
// these they mean. Surfaced to Claude via `claude-reviewer comments` so it
// doesn't always treat a comment as a mandate to change code.
export const CommentResolutionMode = {
  // Just implement it.
  Fix: 'fix',
  // Don't change code yet - reply with a question/counterpoint first.
  Discuss: 'discuss',
  // Implement it if you agree; otherwise reply with why not and leave it
  // unresolved for the reviewer.
  FixIfAgreed: 'fix_if_agreed',
} as const;
export type CommentResolutionMode =
  (typeof CommentResolutionMode)[keyof typeof CommentResolutionMode];

// Whether a comment's commit/line coordinates still resolve after a
// rebase/amend/force-push, distinct from the reviewer-facing `resolved`
// (thread addressed) flag on the same table.
export const CommentRelocationStatus = {
  Active: 'active',
  Orphaned: 'orphaned',
} as const;
export type CommentRelocationStatus =
  (typeof CommentRelocationStatus)[keyof typeof CommentRelocationStatus];

export const ChangeType = {
  Added: 'added',
  Modified: 'modified',
  Deleted: 'deleted',
  Renamed: 'renamed',
} as const;
export type ChangeType = (typeof ChangeType)[keyof typeof ChangeType];

export const ReviewAction = {
  Approve: 'approve',
  RequestChanges: 'request_changes',
  Comment: 'comment',
} as const;
export type ReviewAction = (typeof ReviewAction)[keyof typeof ReviewAction];

// How the PR sidebar lists the changed files: by folder; by folder with each
// chain of folders that contain one folder as one row, as VS Code's compact
// folders do; or by path, without folders.
export const FileListMode = {
  Tree: 'tree',
  Compact: 'compact',
  List: 'list',
} as const;
export type FileListMode = (typeof FileListMode)[keyof typeof FileListMode];

// Where a reviewed mark that isn't stored comes from: the squashed commit this
// commit folds into in the autosquash preview has it (Preview), every commit
// folded into this squashed one has it (Commits; see lib/reviewed-cascade.ts),
// or every change of the file is marked reviewed (Changes; see
// lib/reviewed-changes.ts).
// What a reviewed mark set from the PR page covers: one file, a commit's
// message, or a whole commit (its message and every file in its diff).
export const ReviewedTarget = {
  File: 'file',
  Message: 'message',
  Commit: 'commit',
} as const;
export type ReviewedTarget = (typeof ReviewedTarget)[keyof typeof ReviewedTarget];

export const ReviewedVia = {
  Preview: 'preview',
  Commits: 'commits',
  Changes: 'changes',
} as const;
export type ReviewedVia = (typeof ReviewedVia)[keyof typeof ReviewedVia];

// How a PR's branch compares with the remote-tracking branch it is pushed to
// (see getPushStatus in lib/git.ts).
export const PushStatus = {
  // The branch has no remote-tracking branch.
  NotPushed: 'not_pushed',
  // The branch's upstream is set, but its remote-tracking branch no longer
  // exists, as after `git fetch --prune` once the remote branch is deleted.
  RemoteDeleted: 'remote_deleted',
  InSync: 'in_sync',
  Ahead: 'ahead',
  Behind: 'behind',
  Diverged: 'diverged',
  // The repository or the local branch is missing, or the repository has no
  // remote.
  Unknown: 'unknown',
} as const;
export type PushStatus = (typeof PushStatus)[keyof typeof PushStatus];
