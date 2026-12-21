// Sample data for stories: one PR with three commits, a diff over four files
// and a few comment threads.
import type {
  AutosquashView,
  Comment,
  CommentReply,
  CommentWithReplies,
  CommitInfo,
  FileInfo,
  PRData,
  PullRequest,
} from '../app/prs/[id]/types';
import {
  AuthorKind,
  ChangeType,
  CommentResolutionMode,
  CommentTargetType,
  LineType,
  PullRequestStatus,
  PushStatus,
} from '../lib/enum';
import type { SquashedCommit } from '../lib/git';
import type { PushInfo } from '../lib/push-status';
import type { StackEntry } from '../lib/stack';

export const PR_ID = '3f2b9c1e-7a4d-4e8b-9c2f-1d5e6a7b8c9d';

export const pr: PullRequest = {
  uuid: PR_ID,
  repo_path: '/Users/dev/projects/shop',
  title: 'Add order totals with discounts',
  description:
    'Adds `orderTotal()` and applies percentage discounts.\n\n- Rounds to cents\n- Rejects negative quantities\n\nFixes #12',
  base_ref: 'main',
  head_ref: 'feature/order-totals',
  status: PullRequestStatus.Pending,
  created_at: '2026-12-10 09:15:00',
  updated_at: '2026-12-11 14:02:00',
};

const sha = (c: string) => c.repeat(40);

export const commits: CommitInfo[] = [
  {
    sha: sha('a'),
    shortSha: 'aaaaaaa',
    message: 'Add orderTotal()',
    body: 'Sums line items and rounds the result to cents.',
    author: 'Claude',
    date: '2026-12-10T09:10:00Z',
  },
  {
    sha: sha('b'),
    shortSha: 'bbbbbbb',
    message: 'Apply percentage discounts',
    body: '',
    author: 'Claude',
    date: '2026-12-10T10:30:00Z',
  },
  {
    sha: sha('c'),
    shortSha: 'ccccccc',
    message: 'fixup! Add orderTotal()',
    body: '',
    author: 'Claude',
    date: '2026-12-11T13:55:00Z',
  },
];

export const files: FileInfo[] = [
  { path: 'lib/total.ts', changeType: ChangeType.Modified, additions: 6, deletions: 2 },
  { path: 'lib/discount.ts', changeType: ChangeType.Added, additions: 5, deletions: 0 },
  { path: 'lib/legacy/sum.ts', changeType: ChangeType.Deleted, additions: 0, deletions: 3 },
  { path: 'README.md', changeType: ChangeType.Modified, additions: 2, deletions: 0 },
];

export const diff = [
  'diff --git a/lib/total.ts b/lib/total.ts',
  'index 1111111..2222222 100644',
  '--- a/lib/total.ts',
  '+++ b/lib/total.ts',
  '@@ -20,6 +20,10 @@ export interface LineItem {',
  ' export function orderTotal(items: LineItem[]): number {',
  '   let sum = 0;',
  '   for (const item of items) {',
  '-    sum += item.price * item.qty;',
  '+    if (item.qty < 0) {',
  "+      throw new Error('Negative quantity');",
  '+    }',
  '+    sum += item.price * item.qty;',
  '   }',
  '-  return sum;',
  '+  return Math.round(sum * 100) / 100;',
  '+',
  ' }',
  'diff --git a/lib/discount.ts b/lib/discount.ts',
  'new file mode 100644',
  'index 0000000..3333333',
  '--- /dev/null',
  '+++ b/lib/discount.ts',
  '@@ -0,0 +1,5 @@',
  "+import { orderTotal, type LineItem } from './total';",
  '+',
  '+export function discounted(items: LineItem[], percent: number): number {',
  '+  return orderTotal(items) * (1 - percent / 100);',
  '+}',
  'diff --git a/lib/legacy/sum.ts b/lib/legacy/sum.ts',
  'deleted file mode 100644',
  'index 4444444..0000000',
  '--- a/lib/legacy/sum.ts',
  '+++ /dev/null',
  '@@ -1,3 +0,0 @@',
  '-export function sum(xs: number[]) {',
  '-  return xs.reduce((a, b) => a + b, 0);',
  '-}',
  'diff --git a/README.md b/README.md',
  'index 5555555..6666666 100644',
  '--- a/README.md',
  '+++ b/README.md',
  '@@ -1,3 +1,5 @@',
  ' # Shop',
  ' ',
  ' Order handling for the shop.',
  '+',
  '+Use `orderTotal()` for a cart total and `discounted()` to apply a discount.',
  '',
].join('\n');

const baseComment: Comment = {
  id: 1,
  uuid: 'c1a2b3c4',
  file_path: 'lib/total.ts',
  line_number: 28,
  end_line_number: 28,
  commit_sha: null,
  target_type: CommentTargetType.Line,
  line_type: LineType.New,
  content: 'Rounding here hides float errors from callers. Could we keep cents as integers?',
  resolved: false,
  resolution_mode: CommentResolutionMode.Fix,
  review_action: null,
  created_at: '2026-12-11 10:00:00',
  paired_line_number: null,
  paired_end_line_number: null,
  anchor_content: '  return Math.round(sum * 100) / 100;',
  anchor_context_before: null,
  anchor_context_after: null,
  author: 'You',
  author_kind: AuthorKind.Human,
  source_url: null,
  edited_at: null,
};

export function makeComment(overrides: Partial<Comment> = {}): Comment {
  return { ...baseComment, ...overrides };
}

export function makeReply(overrides: Partial<CommentReply> = {}): CommentReply {
  return {
    id: 10,
    uuid: 'r1d2e3f4',
    author: 'Claude',
    author_kind: AuthorKind.Agent,
    content: 'Good point. I switched `LineItem.price` to integer cents in the next commit.',
    source_url: null,
    edited_at: null,
    created_at: '2026-12-11 10:05:00',
    ...overrides,
  };
}

export const lineThread: CommentWithReplies = {
  comment: makeComment(),
  replies: [makeReply()],
};

export const suggestionThread: CommentWithReplies = {
  comment: makeComment({
    id: 2,
    uuid: 'c5d6e7f8',
    line_number: 24,
    end_line_number: 26,
    content:
      "A guard clause reads better here:\n\n```suggestion\n    if (item.qty < 0) throw new Error('Negative quantity');\n```",
    resolution_mode: CommentResolutionMode.Discuss,
  }),
  replies: [],
};

export const resolvedThread: CommentWithReplies = {
  comment: makeComment({
    id: 3,
    uuid: 'c9a8b7c6',
    file_path: 'lib/discount.ts',
    line_number: 4,
    end_line_number: 4,
    content: 'Should `percent` be clamped to 0-100?',
    resolved: true,
  }),
  replies: [makeReply({ uuid: 'r5e6f7a8', content: 'Clamped it and added a test.' })],
};

export const commitMessageThread: CommentWithReplies = {
  comment: makeComment({
    id: 4,
    uuid: 'cm1b2c3d',
    target_type: CommentTargetType.CommitMessage,
    file_path: '',
    line_number: 1,
    end_line_number: 1,
    commit_sha: commits[0].sha,
    content: 'Mention the rounding in the subject line.',
    anchor_content: null,
  }),
  replies: [],
};

// A line comment made against the second commit's own diff.
export const commitSpecificThread: CommentWithReplies = {
  comment: makeComment({
    id: 5,
    uuid: 'cs4e5f6a',
    file_path: 'lib/total.ts',
    commit_sha: commits[1].sha,
    line_number: 23,
    end_line_number: 23,
    content: 'This loop runs twice per render.',
    anchor_content: '    sum += item.price * item.qty;',
  }),
  replies: [],
};

export const comments: CommentWithReplies[] = [
  lineThread,
  suggestionThread,
  resolvedThread,
  commitMessageThread,
];

export const squashedCommits: SquashedCommit[] = [
  {
    ...commits[0],
    sha: sha('d'),
    shortSha: 'ddddddd',
    originalSha: commits[0].sha,
    absorbed: [
      {
        sha: commits[2].sha,
        shortSha: commits[2].shortSha,
        message: commits[2].message,
        kind: 'fixup',
      },
    ],
    rewritten: true,
    messageNeedsEdit: false,
    messageSources: [commits[0].sha],
    unmatchedMarker: false,
  },
  {
    ...commits[1],
    sha: sha('e'),
    shortSha: 'eeeeeee',
    originalSha: commits[1].sha,
    absorbed: [],
    rewritten: true,
    messageNeedsEdit: false,
    messageSources: [commits[1].sha],
    unmatchedMarker: false,
  },
];

// The branch of AutosquashView with commits, so stories can spread it.
export const autosquash: Extract<AutosquashView, { error: null }> = {
  error: null,
  commits: squashedCommits,
  conflict: null,
  matchesHead: true,
  sourceShas: commits.map((c) => c.sha),
};

export const pushStatus: PushInfo = {
  status: PushStatus.Ahead,
  remoteBranch: `origin/${pr.head_ref}`,
  ahead: 1,
  behind: 0,
};

export const stack: StackEntry[] = [
  {
    uuid: 'root-pr',
    title: 'Add LineItem model',
    status: PullRequestStatus.Approved,
    head_ref: 'feature/line-items',
    base_ref: 'main',
    depth: 0,
    stale: false,
    push: {
      status: PushStatus.InSync,
      remoteBranch: 'origin/feature/line-items',
      ahead: 0,
      behind: 0,
    },
  },
  {
    uuid: PR_ID,
    title: pr.title,
    status: pr.status,
    head_ref: pr.head_ref,
    base_ref: 'feature/line-items',
    depth: 1,
    stale: false,
    push: pushStatus,
  },
  {
    uuid: 'child-pr',
    title: 'Show totals in the cart',
    status: PullRequestStatus.ChangesRequested,
    head_ref: 'feature/cart-totals',
    base_ref: pr.head_ref,
    depth: 2,
    stale: true,
    push: { status: PushStatus.NotPushed, remoteBranch: null, ahead: 0, behind: 0 },
  },
];

export const prData: PRData = {
  pr,
  version: 'fixture',
  diff,
  files,
  comments,
  commits,
  reviewedFiles: [],
  reviewedMessages: [],
  reviewedChanges: {},
  whitespaceHidden: false,
  whitespaceOnlyPaths: [],
  reviewedCommits: [],
  repoAvailable: true,
  autosquash,
  previewCommits: [],
  stack,
  adjacentPRs: {
    previous: { uuid: 'root-pr', title: 'Add LineItem model', commit: null },
    next: { uuid: 'child-pr', title: 'Show totals in the cart', commit: null },
  },
  linkedRefs: { prs: [], comments: [], relocatedCommits: {} },
  githubRepo: null,
};
