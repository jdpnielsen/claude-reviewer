import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { Option, type Command } from 'commander';

import { captureAnchor } from '../../lib/comment-anchor';
import { blobRef } from '../../lib/comment-relocation';
import {
  addComment,
  addReply,
  deleteComment,
  deleteReply,
  getCommentById,
  getCommentByUuid,
  getCommentsWithReplies,
  getReplies,
  getReplyByUuid,
  getReviews,
  moveComment,
  moveCommitMessageComment,
  resolveAuthorId,
  resolveComment,
  submitReview,
  updateCommentContent,
  updateReplyContent,
  type Comment,
  type CommentAnchor,
  type CommentReply,
  type PullRequest,
} from '../../lib/database';
import {
  AuthorKind,
  CommentResolutionMode,
  CommentTargetType,
  LineType,
  PullRequestStatus,
  ReviewAction,
} from '../../lib/enum';
import { compareSinceApproval } from '../../lib/reapproval';
import { commentJson, inAutosquashPreview, prCommits, printComment } from '../comment-format';
import { fail, requirePR } from '../context';
import { escape, print, printRaw } from '../output';

const MODE_CHOICES: Record<string, CommentResolutionMode> = {
  fix: CommentResolutionMode.Fix,
  discuss: CommentResolutionMode.Discuss,
  'fix-if-agreed': CommentResolutionMode.FixIfAgreed,
};

const LOCATION_RE = /^(.+):(\d+)(?:-(\d+))?$/;

/** The message of an Error, or the value as a string. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hasGitDir(repoPath: string): boolean {
  return fs.existsSync(path.join(path.resolve(repoPath), '.git'));
}

/** The PR repo's absolute path, or print `Not a git repository` and exit 1. */
function requireRepo(pr: PullRequest): string {
  const repoPath = path.resolve(pr.repo_path);
  if (!hasGitDir(repoPath)) fail(`Not a git repository: ${escape(repoPath)}`);
  return repoPath;
}

/** The PR's commits, or null if the repo or the commit range is not available. */
function prCommitsOrNull(pr: PullRequest): Set<string> | null {
  if (!hasGitDir(pr.repo_path)) return null;
  try {
    return prCommits(pr);
  } catch {
    return null;
  }
}

/** The full SHA of the commit `ref` refers to, or null if it doesn't resolve. */
function resolveRef(repoPath: string, ref: string): string | null {
  try {
    return execFileSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], {
      cwd: repoPath,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

/** The SHA of `ref` if it is one of the PR's commits; otherwise prints an error and exits 1. */
function resolvePRCommit(repoPath: string, commits: Set<string>, ref: string): string {
  const sha = resolveRef(repoPath, ref);
  if (sha === null || !commits.has(sha)) {
    fail(`'${escape(ref)}' is not one of this PR's commits`);
  }
  return sha;
}

/**
 * The anchor for a new comment, read from the blob its line number is
 * measured against, or null if the file or line doesn't exist there.
 */
function anchorFor(
  repoPath: string,
  commitSha: string | null,
  base: string,
  head: string,
  lineType: LineType,
  filePath: string,
  lineNumber: number,
): CommentAnchor | null {
  return captureAnchor(repoPath, blobRef(commitSha, base, head, lineType), filePath, lineNumber);
}

interface LineTarget {
  filePath: string;
  start: number;
  end: number;
  lineType: LineType;
  commitSha: string | null;
  anchor: CommentAnchor;
}

/**
 * Validate a `--line FILE:LINE[-END]` against the PR's diff (or one of its
 * commits' diffs, with --commit) and capture the anchor a comment there
 * needs. Prints an error and exits 1 for a location no comment can be shown on.
 */
function resolveLineTarget(
  pr: PullRequest,
  repoPath: string,
  commits: Set<string>,
  location: string,
  old: boolean,
  commitRef: string | undefined,
): LineTarget {
  const match = LOCATION_RE.exec(location);
  if (!match) {
    fail(`--line must be FILE:LINE or FILE:START-END, got '${escape(location)}'`);
  }
  const [, filePath, startText, endText] = match;
  const start = Number.parseInt(startText, 10);
  const end = endText ? Number.parseInt(endText, 10) : start;
  if (start < 1 || end < start) {
    fail(`Invalid line range in '${escape(location)}'`);
  }

  const commitSha = commitRef ? resolvePRCommit(repoPath, commits, commitRef) : null;
  const lineType = old ? LineType.Old : LineType.New;
  const diffRange = commitSha
    ? `${commitSha}^..${commitSha}`
    : `${pr.base_commit}...${pr.head_commit}`;
  // --no-renames lists a renamed file under both its old and new path, so
  // either side's path is found.
  const changed = execFileSync('git', ['diff', '--no-renames', '--name-only', diffRange], {
    cwd: repoPath,
    encoding: 'utf-8',
    maxBuffer: 10 * 1024 * 1024,
  }).split('\n');
  if (!changed.includes(filePath)) {
    fail(`${escape(filePath)} isn't changed in this diff`);
  }

  const capture = (line: number) =>
    anchorFor(repoPath, commitSha, pr.base_commit, pr.head_commit, lineType, filePath, line);
  const anchor = capture(start);
  if (anchor === null || capture(end) === null) {
    fail(`${escape(filePath)} has no line ${anchor ? end : start} on the ${lineType} side`);
  }

  return { filePath, start, end, lineType, commitSha, anchor };
}

/** A comment, or one of its replies, given by UUID on a PR. */
interface ThreadItem {
  comment: Comment;
  reply: CommentReply | null;
}

function itemUuid(item: ThreadItem): string {
  return item.reply ? item.reply.uuid : item.comment.uuid;
}

function itemWhat(item: ThreadItem): string {
  return item.reply ? 'reply' : 'comment';
}

function itemAuthor(item: ThreadItem): string | null {
  return item.reply ? item.reply.author : item.comment.author;
}

function itemAuthorKind(item: ThreadItem): AuthorKind {
  return item.reply ? item.reply.author_kind : item.comment.author_kind;
}

function itemSourceUrl(item: ThreadItem): string | null {
  return item.reply ? item.reply.source_url : item.comment.source_url;
}

/** The comment or reply with this UUID on the PR; otherwise prints an error and exits 1. */
function findThreadItem(prId: string, uuid: string): ThreadItem {
  const pr = requirePR(prId);
  let reply: CommentReply | null = null;
  let comment = getCommentByUuid(uuid);
  if (comment === null) {
    reply = getReplyByUuid(uuid);
    comment = reply ? getCommentById(reply.comment_id) : null;
  }
  if (comment === null || comment.pr_id !== pr.id) {
    fail(`No comment or reply '${escape(uuid)}' on PR ${escape(prId)}`);
  }
  return { comment, reply };
}

/**
 * Exit 1 unless `force` is set or an agent wrote the item. An agent may change
 * its own comments and replies; text the reviewer or a GitHub user wrote
 * requires --force.
 */
function refuseUnlessAgentsOwn(item: ThreadItem, verb: string, force: boolean): void {
  if (force) return;
  const sourceUrl = itemSourceUrl(item);
  const author = itemAuthor(item);
  if (sourceUrl) {
    fail(
      `This ${itemWhat(item)} was mirrored from GitHub ` +
        `(${escape(sourceUrl)}) - it's ${escape(String(author))}'s, not yours to ${verb}.`,
    );
  }
  if (itemAuthorKind(item) !== AuthorKind.Agent) {
    fail(
      `This ${itemWhat(item)} was written by ${escape(author || 'the reviewer')}, ` +
        `not an agent. Only ${verb} it if they asked you to (--force).`,
    );
  }
}

interface CommentsOptions {
  format: string;
  unresolved?: boolean;
  awaitingAgent?: boolean;
  awaitingHuman?: boolean;
}

/** Whether an agent wrote the thread's last message: its last reply, or the comment itself. */
function lastMessageByAgent({ comment, replies }: { comment: Comment; replies: CommentReply[] }) {
  return (replies.at(-1) ?? comment).author_kind === AuthorKind.Agent;
}

function comments(prId: string, options: CommentsOptions): void {
  const pr = requirePR(prId);
  const reviews = getReviews(prId);
  const awaiting = options.awaitingAgent || options.awaitingHuman;
  const threads = getCommentsWithReplies(prId, Boolean(options.unresolved || awaiting)).filter(
    (thread) => !awaiting || lastMessageByAgent(thread) === Boolean(options.awaitingHuman),
  );
  // Without the repo, comments are listed without autosquash preview labels.
  const commits = prCommitsOrNull(pr);

  if (options.format === 'json') {
    const output = {
      pr_id: prId,
      reviews: reviews.map((r) => ({
        action: r.action,
        summary: r.summary,
        created_at: r.created_at,
      })),
      comments: threads.map(({ comment, replies }) =>
        commentJson(comment, replies, inAutosquashPreview(comment, commits)),
      ),
    };
    printRaw(JSON.stringify(output, null, 2));
    return;
  }

  // Review summaries come first.
  if (reviews.length > 0) {
    print('[bold]Review Summary:[/bold]');
    for (const r of reviews) {
      const approved = r.action === ReviewAction.Approve;
      const color = approved ? 'green' : 'yellow';
      const label = approved ? 'Approved' : 'Changes Requested';
      const summary = r.summary ? `: ${escape(r.summary)}` : '';
      print(`  [${color}]${label}[/${color}]${summary}`);
    }
    print();
  }

  if (threads.length > 0) {
    print('[bold]Inline Comments:[/bold]\n');
    for (const { comment, replies } of threads) {
      printComment(comment, replies, '  ', inAutosquashPreview(comment, commits));
      print();
    }
  } else if (reviews.length === 0) {
    print('[dim]No comments or reviews found[/dim]');
  }
}

function reply(prId: string, commentUuid: string, message: string, author: string): void {
  requirePR(prId);
  if (!getCommentByUuid(commentUuid)) {
    fail(`Comment '${escape(commentUuid)}' not found`);
  }
  let replyUuid: string;
  try {
    replyUuid = addReply(commentUuid, message, { authorId: resolveAuthorId(author) });
  } catch (error) {
    fail(escape(errorMessage(error)));
  }
  print(`[green]Reply added to comment ${escape(commentUuid)}[/green]`);
  print(`[dim]Reply ID: ${replyUuid}[/dim]`);
}

function edit(prId: string, uuid: string, message: string, force: boolean): void {
  const item = findThreadItem(prId, uuid);
  const sourceUrl = itemSourceUrl(item);
  if (sourceUrl) {
    // Rejected even with --force: a re-run of `mirror` matches by URL and
    // does not restore GitHub's text, so the two would differ.
    fail(
      `This ${itemWhat(item)} was mirrored from GitHub - edit it there ` +
        `(${escape(sourceUrl)}), or \`retract --force\` it and re-run \`mirror\`.`,
    );
  }
  refuseUnlessAgentsOwn(item, 'edit', force);
  if (!message.trim()) {
    fail('The new text is empty - use `retract` to remove it');
  }
  if (item.reply) {
    updateReplyContent(item.reply.uuid, message);
  } else {
    updateCommentContent(item.comment.uuid, message);
  }
  print(`[green]Edited ${itemWhat(item)} ${itemUuid(item)}[/green]`);
}

function retract(prId: string, uuid: string, force: boolean): void {
  const item = findThreadItem(prId, uuid);
  refuseUnlessAgentsOwn(item, 'retract', force);
  if (item.reply) {
    deleteReply(item.reply.uuid);
    print(`[green]Retracted reply ${itemUuid(item)}[/green]`);
    return;
  }
  const others = getReplies(item.comment.uuid).filter(
    (r) => r.author_kind !== AuthorKind.Agent || r.source_url,
  );
  if (others.length > 0 && !force) {
    const who = [...new Set(others.map((r) => r.author))].sort().join(', ');
    fail(
      `${escape(who)} replied to this comment - retracting it would delete ` +
        'their replies too. Reply instead, or --force if they asked you to.',
    );
  }
  deleteComment(item.comment.uuid);
  print(`[green]Retracted comment ${itemUuid(item)} and its thread[/green]`);
}

function resolve(prId: string, commentUuid: string, reopen: boolean): void {
  const item = findThreadItem(prId, commentUuid);
  if (item.reply) {
    fail(`'${escape(commentUuid)}' is a reply - resolve its comment ${item.comment.uuid}`);
  }
  resolveComment(item.comment.uuid, !reopen);
  const state = reopen ? 'unresolved' : 'resolved';
  print(`[green]Marked comment ${item.comment.uuid} ${state}[/green]`);
}

/** Resolve `author` and run `add` with its id; an unknown author prints an error and exits 1. */
function addWithAuthor(author: string, add: (authorId: number) => string): string {
  try {
    return add(resolveAuthorId(author));
  } catch (error) {
    fail(escape(errorMessage(error)));
  }
}

/**
 * Print what changed in a PR since its latest approval, file by file, so the
 * approval can be re-applied when the changes are the same or the differences
 * are understood.
 */
function sinceApproval(prId: string, format: string): void {
  requirePR(prId);
  let comparison;
  try {
    comparison = compareSinceApproval(prId);
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  }
  if (format === 'json') {
    const { approval, ...files } = comparison;
    printRaw(
      JSON.stringify(
        { approvedAt: approval.created_at, summary: approval.summary, ...files },
        null,
        2,
      ),
    );
    return;
  }

  const { approval, approvedRevision, currentRevision, same, changed, added, removed } = comparison;
  print(
    `Approved ${escape(approval.created_at)} at revision ${approvedRevision}; ` +
      `the diff is now at revision ${currentRevision}`,
  );
  if (approval.summary) print(`[dim]${escape(approval.summary)}[/dim]`);
  if (!changed.length && !added.length && !removed.length) {
    print('[green]Every file has the same changes as when it was approved[/green]');
  }
  if (same.length)
    print(`\n[green]Same changes[/green] (${same.length}): ${escape(same.join(', '))}`);
  for (const file of changed) {
    print(`\n[yellow]Changed:[/yellow] ${escape(file.path)}`);
    print('[dim]-- when approved --[/dim]');
    printRaw(file.approved);
    print('[dim]-- now --[/dim]');
    printRaw(file.current);
  }
  for (const file of added) {
    print(`\n[yellow]Not in the approved diff:[/yellow] ${escape(file.path)}`);
    printRaw(file.diff);
  }
  for (const file of removed) {
    print(`\n[yellow]No longer changed:[/yellow] ${escape(file.path)}`);
    printRaw(file.diff);
  }
}

/**
 * Approve a PR as an agent. The message becomes the review's summary, a
 * comment by `author`, so the web UI and `comments` show who approved it.
 */
function approve(prId: string, message: string, author: string): void {
  const pr = requirePR(prId);
  if (pr.status === PullRequestStatus.Merged || pr.status === PullRequestStatus.Closed) {
    fail(`PR '${escape(prId)}' is already ${pr.status}`);
  }
  if (!message.trim()) fail('Give a message saying what was checked');

  const commentUuid = addWithAuthor(author, (authorId) => {
    submitReview(prId, ReviewAction.Approve, message);
    return addComment(
      prId,
      '',
      0,
      message,
      LineType.New,
      0,
      null,
      CommentTargetType.ReviewSummary,
      null,
      null,
      null,
      CommentResolutionMode.Fix,
      ReviewAction.Approve,
      AuthorKind.Human,
      { authorId },
    );
  });
  print(`[green]PR #${prId} approved[/green] [dim](review summary ${commentUuid})[/dim]`);
}

interface CommentOptions {
  line?: string;
  old?: boolean;
  commit?: string;
  commitMessage?: string;
  mode: string;
  author: string;
}

function comment(prId: string, message: string, options: CommentOptions): void {
  const pr = requirePR(prId);
  const { line: location, old = false, commit: commitRef, commitMessage: messageRef } = options;

  if (Boolean(location) === Boolean(messageRef)) {
    fail('Give exactly one of --line or --commit-message');
  }
  if (messageRef && (old || commitRef)) {
    fail('--old and --commit only apply to a --line comment');
  }

  const repoPath = requireRepo(pr);
  const commits = prCommits(pr);
  const resolutionMode = MODE_CHOICES[options.mode];

  let commentUuid: string;
  let where: string;
  if (messageRef) {
    const commitSha = resolvePRCommit(repoPath, commits, messageRef);
    commentUuid = addWithAuthor(options.author, (authorId) =>
      addComment(
        pr.uuid,
        '',
        0,
        message,
        LineType.New,
        0,
        commitSha,
        CommentTargetType.CommitMessage,
        null,
        null,
        null,
        resolutionMode,
        null,
        AuthorKind.Human,
        { authorId },
      ),
    );
    where = `commit message of ${messageRef}`;
  } else {
    const target = resolveLineTarget(pr, repoPath, commits, location ?? '', old, commitRef);
    commentUuid = addWithAuthor(options.author, (authorId) =>
      addComment(
        pr.uuid,
        target.filePath,
        target.start,
        message,
        target.lineType,
        target.end,
        target.commitSha,
        CommentTargetType.Line,
        target.anchor,
        null,
        null,
        resolutionMode,
        null,
        AuthorKind.Human,
        { authorId },
      ),
    );
    where = location ?? '';
  }

  print(`[green]Comment added on ${escape(where)}[/green]`);
  print(`[dim]Comment ID: ${commentUuid}[/dim]`);
}

interface MoveOptions {
  line?: string;
  old?: boolean;
  commit?: string;
  commitMessage?: string;
}

function move(prId: string, commentUuid: string, options: MoveOptions): void {
  const pr = requirePR(prId);
  const { line: location, commitMessage: messageRef } = options;
  if (Boolean(location) === Boolean(messageRef)) {
    fail('Give exactly one of --line or --commit-message');
  }
  if (messageRef && (options.old || options.commit)) {
    fail('--old and --commit only apply to --line');
  }

  const existing = getCommentByUuid(commentUuid);
  if (!existing || existing.pr_id !== pr.id) {
    fail(`Comment '${escape(commentUuid)}' not found on PR '${escape(prId)}'`);
  }
  const onMessage = existing.target_type === CommentTargetType.CommitMessage;
  if (messageRef && !onMessage) {
    fail('This is a line comment - move it with --line');
  }
  if (location && onMessage) {
    fail("This comment is on a commit's message - move it with --commit-message");
  }

  const repoPath = requireRepo(pr);
  const commits = prCommits(pr);
  if (messageRef) {
    moveCommitMessageComment(commentUuid, resolvePRCommit(repoPath, commits, messageRef));
    print(
      `[green]Comment ${escape(commentUuid)} moved to the commit message of ` +
        `${escape(messageRef)}[/green]`,
    );
    return;
  }

  const target = resolveLineTarget(
    pr,
    repoPath,
    commits,
    location ?? '',
    Boolean(options.old),
    options.commit,
  );
  moveComment(
    commentUuid,
    target.filePath,
    target.start,
    target.end,
    target.lineType,
    target.commitSha,
    target.anchor,
  );
  print(`[green]Comment ${escape(commentUuid)} moved to ${escape(location ?? '')}[/green]`);
}

export function register(program: Command): void {
  program
    .command('comments')
    .description(
      'Get comments for a PR with file/line references.\n\n' +
        'Shows both review summaries (from Submit Review) and inline comments.',
    )
    .argument('<pr_id>')
    .addOption(new Option('-f, --format <format>').choices(['text', 'json']).default('text'))
    .option('-u, --unresolved', 'Show only unresolved comments')
    .addOption(
      new Option(
        '--awaiting-agent',
        'Show only unresolved threads whose last message is not by an agent',
      ).conflicts('awaitingHuman'),
    )
    .option('--awaiting-human', 'Show only unresolved threads whose last message is by an agent')
    .action((prId: string, options: CommentsOptions) => comments(prId, options));

  program
    .command('reply')
    .description('Reply to a comment explaining what was done to address it.')
    .argument('<pr_id>')
    .argument('<comment_uuid>')
    .argument('<message>')
    .option(
      '-a, --author <author>',
      "Author: 'me' (default human), 'claude' (default agent, default value), or a registered author name",
      'claude',
    )
    .action((prId: string, commentUuid: string, message: string, options: { author: string }) =>
      reply(prId, commentUuid, message, options.author),
    );

  program
    .command('edit')
    .description(
      'Rewrite a comment or reply you wrote.\n\n' +
        "ITEM_UUID is a comment's or a reply's ID, as `comments` prints them. The " +
        'web UI marks it edited, so the reviewer can tell it changed after they ' +
        'may have read it. Text a human or a GitHub user wrote is refused without --force.',
    )
    .argument('<pr_id>')
    .argument('<item_uuid>')
    .argument('<message>')
    .option('--force', 'Edit text a human or a GitHub user wrote - only when they asked you to')
    .action((prId: string, uuid: string, message: string, options: { force?: boolean }) =>
      edit(prId, uuid, message, Boolean(options.force)),
    );

  program
    .command('retract')
    .description(
      'Delete a comment or reply you wrote.\n\n' +
        'Retracting a comment removes its whole thread, so one that anyone but an ' +
        'agent replied to is refused without --force - as is text a human or a ' +
        'GitHub user wrote. A retracted mirrored item comes back on the next `mirror` run.',
    )
    .argument('<pr_id>')
    .argument('<item_uuid>')
    .option(
      '--force',
      'Remove what a human or a GitHub user wrote, or a thread they replied to - only when they asked you to',
    )
    .action((prId: string, uuid: string, options: { force?: boolean }) =>
      retract(prId, uuid, Boolean(options.force)),
    );

  program
    .command('resolve')
    .description(
      'Mark a comment thread resolved (or, with --reopen, unresolved).\n\n' +
        "Resolving is normally the reviewer's call, once they've read your reply: " +
        "do it yourself only when they've asked you to.",
    )
    .argument('<pr_id>')
    .argument('<comment_uuid>')
    .option('--reopen', 'Mark it unresolved again')
    .action((prId: string, commentUuid: string, options: { reopen?: boolean }) =>
      resolve(prId, commentUuid, Boolean(options.reopen)),
    );

  program
    .command('since-approval')
    .description(
      'Show what changed in a PR since its latest approval: the files whose changes are ' +
        'the same, and the diff then and now of every file whose changes differ.',
    )
    .argument('<pr_id>')
    .addOption(new Option('-f, --format <format>').choices(['text', 'json']).default('text'))
    .action((prId: string, options: { format: string }) => sinceApproval(prId, options.format));

  program
    .command('approve')
    .description(
      'Approve a PR, with a message saying what was checked.\n\n' +
        "Approving is the reviewer's call: approve only when the user asked you to " +
        'approve this PR, or to re-apply an approval an update reset once you have ' +
        'checked `since-approval`.',
    )
    .argument('<pr_id>')
    .argument('<message>')
    .option(
      '-a, --author <author>',
      "Author: 'claude' (default agent, default value), 'me' (default human), or a registered author name",
      'claude',
    )
    .action((prId: string, message: string, options: { author: string }) =>
      approve(prId, message, options.author),
    );

  program
    .command('comment')
    .description(
      'Leave a review comment on a PR, shown as written by an agent.\n\n' +
        "Give either --line (a line in the diff) or --commit-message (a commit's message).",
    )
    .argument('<pr_id>')
    .argument('<message>')
    .option(
      '-l, --line <location>',
      'Where to comment, as FILE:LINE or FILE:START-END (the format `comments` prints)',
    )
    .option('--old', "LINE is on the diff's old (deleted) side")
    .option('-c, --commit <ref>', "Comment on this commit's own diff instead of the whole PR's")
    .option('--commit-message <ref>', "Comment on this commit's message instead of a line")
    .addOption(
      new Option('--mode <mode>', 'How the comment should be handled (default: fix)')
        .choices(Object.keys(MODE_CHOICES))
        .default('fix'),
    )
    .option(
      '-a, --author <author>',
      "Author: 'claude' (default agent, default value), 'me' (default human), or a registered author name",
      'claude',
    )
    .action((prId: string, message: string, options: CommentOptions) =>
      comment(prId, message, options),
    );

  program
    .command('move')
    .description(
      'Move a comment to where its code or commit is now.\n\n' +
        "For a comment `update` reported it couldn't re-anchor, once you've found " +
        'where the code it was about went. Move a line comment with --line, and a ' +
        "comment on a commit's message with --commit-message.",
    )
    .argument('<pr_id>')
    .argument('<comment_uuid>')
    .option(
      '-l, --line <location>',
      'Where the comment belongs now, as FILE:LINE or FILE:START-END',
    )
    .option('--old', "LINE is on the diff's old (deleted) side")
    .option('-c, --commit <ref>', "Anchor to this commit's own diff instead of the whole PR's")
    .option('--commit-message <ref>', "Move a commit-message comment onto this commit's message")
    .action((prId: string, commentUuid: string, options: MoveOptions) =>
      move(prId, commentUuid, options),
    );
}
