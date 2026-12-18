// Printing and JSON serialization of comments, shared by `comments`, `show`,
// `update` and `watch`.
import type { Comment, CommentReply, PullRequest } from '../lib/database';
import {
  AuthorKind,
  CommentRelocationStatus,
  CommentResolutionMode,
  CommentTargetType,
  LineType,
  ReviewAction,
} from '../lib/enum';
import { listCommits } from '../lib/git';
import { isMirroredAuthor } from '../lib/mirrored-author';
import { shortSha } from '../lib/short-sha';
import { parseComment } from '../lib/suggestions';
import { escape, print, printRaw } from './output';

/** The SHAs of the commits in the PR's range (base_commit..head_commit). */
export function prCommits(pr: PullRequest): Set<string> {
  return new Set(listCommits(pr.repo_path, pr.base_commit, pr.head_commit).map((c) => c.sha));
}

/**
 * Whether an active comment is keyed to a commit outside the PR's range.
 *
 * That is a commit of the web UI's autosquash preview: the PR's history with
 * its fixup!/amend!/squash! commits folded in, built as unreferenced commits.
 * The web UI moves such comments to the real commits once the branch is
 * autosquashed (see lib/comment-relocation.ts). Always false when
 * `commits` is null (the repo is not available).
 */
export function inAutosquashPreview(c: Comment, commits: Set<string> | null): boolean {
  return (
    commits !== null &&
    c.commit_sha !== null &&
    c.status === CommentRelocationStatus.Active &&
    !commits.has(c.commit_sha)
  );
}

/** The lines of each ```suggestion fence in `content`. */
export function suggestionsIn(content: string): string[][] {
  return parseComment(content).flatMap((s) => (s.type === 'suggestion' ? [s.lines] : []));
}

/** Print comment or reply text, with ```suggestion fences as labeled code blocks. */
function printContent(content: string, indent: string): void {
  for (const segment of parseComment(content)) {
    if (segment.type === 'prose') {
      for (const line of segment.text.split('\n')) print(`${indent}${escape(line)}`);
    } else {
      print(`${indent}[bold]Suggested change:[/bold]`);
      for (const line of segment.lines) printRaw(`${indent}${line}`);
    }
  }
}

/**
 * Print a comment as a location header followed by its indented content and
 * replies.
 *
 * `inPreview`: the comment was made on a commit of the web UI's autosquash
 * preview; see inAutosquashPreview.
 */
export function printComment(
  c: Comment,
  replies: CommentReply[] = [],
  indent = '  ',
  inPreview = false,
): void {
  const sideNote = c.line_type === LineType.Old ? ' [dim]\\[old-side][/dim]' : '';
  const previewNote = inPreview ? ', autosquash preview' : '';
  const commitNote = c.commit_sha ? ` [dim]\\[${shortSha(c.commit_sha)}${previewNote}][/dim]` : '';
  const resolvedNote = c.resolved ? ' [dim]\\[resolved][/dim]' : '';
  const orphanedNote =
    c.status === CommentRelocationStatus.Orphaned ? ' [yellow]\\[orphaned][/yellow]' : '';
  // A mirrored comment always shows its author, since the reviewer to answer
  // is on GitHub.
  const authorNote =
    c.author_kind === AuthorKind.Agent
      ? ` [green]\\[by ${escape(c.author || 'agent')}][/green]`
      : isMirroredAuthor(c.author)
        ? ` [blue]\\[by ${escape(c.author ?? '')}][/blue]`
        : '';
  // Only the non-default modes are shown, so the common "just fix it" case
  // has no label.
  const modeNote =
    c.resolution_mode === CommentResolutionMode.Discuss
      ? ' [yellow]\\[discuss][/yellow]'
      : c.resolution_mode === CommentResolutionMode.FixIfAgreed
        ? ' [yellow]\\[fix-if-agreed][/yellow]'
        : '';
  let location: string;
  if (c.target_type === CommentTargetType.CommitMessage) {
    location = '[cyan]commit message[/cyan]';
  } else if (c.target_type === CommentTargetType.ReviewSummary) {
    location =
      c.review_action === ReviewAction.Approve
        ? '[green]approved[/green]'
        : c.review_action === ReviewAction.Comment
          ? '[cyan]PR comment[/cyan]'
          : '[red]changes requested[/red]';
  } else {
    const lineRef =
      c.end_line_number !== c.line_number
        ? `${c.line_number}-${c.end_line_number}`
        : String(c.line_number);
    location = `[cyan]${escape(c.file_path)}:${lineRef}[/cyan]`;
  }
  const editedNote = c.edited_at ? ' [dim]\\[edited][/dim]' : '';
  print(
    `${indent}${location}${sideNote}${commitNote}${authorNote}${modeNote}${orphanedNote}` +
      `${resolvedNote}${editedNote}  [dim]· ${c.uuid}[/dim]`,
  );
  if (c.source_url) print(`${indent}  [dim]${escape(c.source_url)}[/dim]`);
  printContent(c.content, `${indent}  `);
  for (const reply of replies) {
    const color = reply.author_kind === AuthorKind.Agent ? 'green' : 'blue';
    // The reply's UUID, for `edit` and `retract`.
    const replyEdited = reply.edited_at ? ' edited' : '';
    const label =
      `${indent}  [${color}]↳ ${escape(reply.author)}[/${color}]` +
      ` [dim](${reply.uuid}${replyEdited})[/dim][${color}]:[/${color}]`;
    // A reply can include a suggestion of its own, usually a revised version
    // of one earlier in the thread, so it is printed the same way.
    if (suggestionsIn(reply.content).length > 0) {
      print(label);
      printContent(reply.content, `${indent}    `);
    } else {
      print(`${label} ${escape(reply.content)}`);
    }
  }
}

/** A comment and its replies, as `comments --format json` prints them. */
export function commentJson(c: Comment, replies: CommentReply[], inPreview = false) {
  return {
    uuid: c.uuid,
    file: c.file_path,
    line: c.line_number,
    end_line: c.end_line_number,
    commit_sha: c.commit_sha,
    in_autosquash_preview: inPreview,
    target_type: c.target_type,
    line_type: c.line_type,
    text: c.content,
    suggestions: suggestionsIn(c.content),
    // SQLite returns 0 or 1.
    resolved: Boolean(c.resolved),
    status: c.status,
    resolution_mode: c.resolution_mode,
    review_action: c.review_action,
    author: c.author,
    author_kind: c.author_kind,
    source_url: c.source_url,
    edited_at: c.edited_at,
    replies: replies.map((r) => ({
      uuid: r.uuid,
      author: r.author,
      author_kind: r.author_kind,
      text: r.content,
      suggestions: suggestionsIn(r.content),
      source_url: r.source_url,
      edited_at: r.edited_at,
    })),
  };
}
