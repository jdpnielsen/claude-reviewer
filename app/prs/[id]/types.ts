import type { LinkedComment, LinkedPR } from '@/lib/database';
import {
  AuthorKind,
  ChangeType,
  CommentResolutionMode,
  CommentTargetType,
  LineType,
  PullRequestStatus,
  ReviewAction,
  ReviewedVia,
} from '@/lib/enum';
import type { AutosquashResult, SquashedCommit } from '@/lib/git';
import type { PushInfo } from '@/lib/push-status';
import type { AdjacentPR, StackEntry } from '@/lib/stack';

export interface PullRequest {
  uuid: string;
  repo_path: string;
  title: string;
  description: string;
  base_ref: string;
  head_ref: string;
  status: PullRequestStatus;
  created_at: string;
  updated_at: string;
}

export interface CommentReply {
  id: number;
  uuid: string;
  author: string;
  author_kind: AuthorKind;
  content: string;
  // See Comment.source_url.
  source_url: string | null;
  // See Comment.edited_at.
  edited_at: string | null;
  created_at: string;
}

export interface Comment {
  id: number;
  uuid: string;
  file_path: string;
  line_number: number;
  end_line_number: number;
  commit_sha: string | null;
  target_type: CommentTargetType;
  line_type: LineType;
  content: string;
  resolved: boolean;
  resolution_mode: CommentResolutionMode;
  // Which review action produced this comment, for a target_type
  // ReviewSummary comment - "Approved" vs "Changes requested". NULL for
  // every other comment.
  review_action: ReviewAction | null;
  created_at: string;
  // Old-side range, when this comment spans an adjacent deleted+added line
  // pair. NULL for an ordinary single-side comment.
  paired_line_number: number | null;
  paired_end_line_number: number | null;
  // Captured at creation time against the blob the comment was actually made
  // on (see captureAnchor in the comments API route) - the same fields
  // relocateComments() searches for after a rebase/amend/force-push. Used to
  // try to place a commit-specific comment inline in the cumulative diff too
  // - see findAnchorMatchInDiff.
  anchor_content: string | null;
  anchor_context_before: string | null;
  anchor_context_after: string | null;
  // An agent for `claude-reviewer comment`, otherwise the reviewer (author
  // is null for a comment written before authors existed).
  author: string | null;
  author_kind: AuthorKind;
  // The GitHub comment this was mirrored from by `claude-reviewer mirror` -
  // null for one written here.
  source_url: string | null;
  // When the text was last changed after posting - null if never.
  edited_at: string | null;
}

export interface CommentWithReplies {
  comment: Comment;
  replies: CommentReply[];
}

export type FileInfo = {
  path: string;
  // The path before the change, set only for a renamed file.
  oldPath?: string;
  changeType: ChangeType;
  additions: number;
  deletions: number;
  // Set when the repo's .gitattributes mark the file `linguist-generated`,
  // as GitHub does for files built from others, such as `dist/**`.
  generated?: boolean;
};

export interface CommitInfo {
  sha: string;
  shortSha: string;
  message: string;
  body: string;
  author: string;
  date: string;
}

// A file (optionally scoped to one specific commit's own diff, else the
// cumulative/PR-wide diff) flagged as already reviewed. `current` is false
// once the file's changes in that diff differ from the ones it was marked on
// (a rebase that leaves them the same doesn't flip this - see
// lib/reviewed-marks.ts) - the UI treats a non-current mark the same as no
// mark at all.
//
// `via` is set on a mark that isn't stored but follows from the ones that
// are - see ReviewedVia.
export type ReviewedMark = {
  file_path: string;
  commit_sha: string | null;
  current: boolean;
  marked_at: string;
  via?: ReviewedVia;
};

// A commit message flagged as already reviewed, tracked independently of the
// files the same commit touches. `current` goes false once the message has
// been reworded since marking (a rebase that only re-SHA'd the commit doesn't
// flip it - see lib/git.ts's getCommitMessageHash).
export type ReviewedMessageMark = {
  commit_sha: string;
  current: boolean;
  marked_at: string;
  via?: ReviewedVia;
};

export interface PRData {
  pr: PullRequest;
  diff: string;
  files: FileInfo[];
  comments: CommentWithReplies[];
  commits: CommitInfo[];
  reviewedFiles: ReviewedMark[];
  reviewedMessages: ReviewedMessageMark[];
  // The indexes, as diffChanges (lib/diff-changes.ts) counts them, of the
  // changes marked reviewed in each file of `diff`, by file path. A file with
  // no reviewed change has no entry.
  reviewedChanges: Record<string, number[]>;
  // Set with `?w=1` while the repo is there: `diff` and `files` are made
  // with `git diff -w`, without lines that differ only in whitespace.
  // `reviewedChanges` then indexes that diff's changes.
  whitespaceHidden: boolean;
  // With whitespaceHidden, the files whose changes are all whitespace. They
  // stay in `files`, with no lines in `diff`.
  whitespaceOnlyPaths: string[];
  // Shas (from `commits`) that are reviewed in full - message marked AND
  // every file that commit's own diff touches marked - which is what the
  // commit selector uses to highlight a commit green, without needing to know
  // each commit's file list itself (see the GET /api/prs/[id] route for how
  // it's derived).
  reviewedCommits: string[];
  // False when the PR's repo_path no longer exists (throwaway worktree
  // removed, clone moved), in which case `diff` is the stored snapshot and
  // `commits` is empty - nothing git-backed can be recomputed. The page
  // degrades to a read-and-delete view rather than erroring out.
  repoAvailable: boolean;
  // Only with `?view=autosquash`: the branch as `rebase -i --autosquash`
  // would leave it, or why that couldn't be worked out. Null otherwise.
  autosquash: AutosquashView | null;
  // The autosquash preview's rewritten commits, whenever a comment or
  // reviewed mark is keyed to one (and always with `?view=autosquash`) - to
  // name the commit those were made on. Empty otherwise.
  previewCommits: SquashedCommit[];
  // The stack of PRs this one belongs to (see lib/stack.ts), flattened
  // depth-first from its root. Null when the PR isn't stacked.
  stack: StackEntry[] | null;
  // The PRs before and after this one in `stack`, with the commit to open
  // each at (see getAdjacentPRs). Null when the PR isn't stacked.
  adjacentPRs: { previous: AdjacentPR | null; next: AdjacentPR | null } | null;
  // The PRs, comments and replies whose ids appear in the description,
  // comments and replies, and the commit that each rewritten commit whose SHA
  // appears there became, for linking those references.
  linkedRefs: {
    prs: LinkedPR[];
    comments: LinkedComment[];
    relocatedCommits: Record<string, string>;
  };
  // The GitHub repo ("owner/name") of the repo's origin remote, for linking
  // #7 and full SHAs. Null when origin is not on GitHub or the repo is gone.
  githubRepo: string | null;
  // How the PR's branch compares with its remote-tracking branch (see
  // getPushStatus). Null when the repo is gone or the PR is closed or merged.
  pushStatus: PushInfo | null;
}

export type AutosquashView = ({ error: null } & AutosquashResult) | { error: string };

// Folder tree structure for sidebar
// In-progress line-range selection for a not-yet-submitted comment.
// `pairedStartLine`/`pairedEndLine` (always Old-side, since `lineType` is
// always New whenever they're set) are populated by a shift-click across an
// adjacent deleted+added line pair - see getCrossSideRange.
export interface CommentingAt {
  file: string;
  startLine: number;
  endLine: number;
  lineType: LineType;
  pairedStartLine?: number;
  pairedEndLine?: number;
}

// Anchor for shift-click range selection, tracked separately from
// `CommentingAt` because it must survive across repeated shift-clicks.
// `rowIdx` is this line's position in the file's parsed diffLines array,
// used to detect whether a cross-side shift-click lands in the same
// contiguous change block as the anchor (see getCrossSideRange).
export interface LastClickedLine {
  file: string;
  hunkIndex: number;
  line: number;
  lineType: LineType;
  rowIdx: number;
}

// In-progress edit of an existing comment's content - or of a reply's, when
// replyOf names the comment it replies to.
export type EditingComment = {
  uuid: string;
  content: string;
  replyOf?: string;
  // The comment's resolution mode, to change with its text. Unset for a
  // reply, which has none.
  resolutionMode?: CommentResolutionMode;
};
