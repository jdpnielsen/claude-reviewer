import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { type Command, Option } from 'commander';

import { captureAnchor } from '../../lib/comment-anchor';
import {
  addComment,
  addReply,
  type CommentAnchor,
  ensureAuthor,
  getMirroredSourceUrls,
  type PullRequest,
} from '../../lib/database';
import {
  CommentRelocationStatus,
  CommentResolutionMode,
  CommentTargetType,
  LineType,
} from '../../lib/enum';
import { isRepoAvailable } from '../../lib/git';
import { fail, getCwd, requirePR } from '../context';
import { type MirrorItem, PayloadError, parsePayload, plan, type Skipped } from '../github-mirror';
import { escape, print, printRaw, readStdin } from '../output';

const MODE_CHOICES: Record<string, CommentResolutionMode> = {
  fix: CommentResolutionMode.Fix,
  discuss: CommentResolutionMode.Discuss,
  'fix-if-agreed': CommentResolutionMode.FixIfAgreed,
};

/**
 * The anchor for a new comment on `filePath` at `lineNumber`, read from the
 * PR's base (old side) or head (new side). Null if the file or line isn't
 * there.
 */
function anchorAt(
  pr: PullRequest,
  lineType: LineType,
  filePath: string,
  lineNumber: number,
): CommentAnchor | null {
  const ref = lineType === LineType.Old ? pr.base_commit : pr.head_commit;
  return captureAnchor(pr.repo_path, ref, filePath, lineNumber);
}

/**
 * The anchor for a mirrored line comment on this PR's whole diff, or null if
 * it can't be placed there: GitHub marks it outdated, the file isn't in this
 * diff, or the line isn't in the file.
 */
function placeMirroredLine(
  pr: PullRequest,
  changed: Set<string>,
  item: MirrorItem,
): CommentAnchor | null {
  const filePath = item.path!;
  if (item.outdated || !changed.has(filePath)) return null;
  const anchor = anchorAt(pr, item.lineType, filePath, item.startLine!);
  if (anchor === null || anchorAt(pr, item.lineType, filePath, item.endLine!) === null) {
    return null;
  }
  return anchor;
}

interface Entry {
  type: MirrorItem['kind'];
  author: string;
  orphaned: boolean;
  location?: string;
  comment_uuid?: string;
  reply_uuid?: string;
  source_url?: string;
}

interface MirrorOptions {
  mode: string;
  dryRun?: boolean;
  format: string;
}

function readSource(command: Command, source: string): Promise<string> {
  if (source === '-') return readStdin();
  try {
    return Promise.resolve(fs.readFileSync(path.resolve(getCwd(), source), 'utf-8'));
  } catch {
    // click.File reported an unreadable SOURCE as a usage error (exit 2).
    command.error(`Error: Invalid value for '[SOURCE]': '${source}': No such file or directory`, {
      exitCode: 2,
    });
  }
}

async function mirror(
  prId: string,
  source: string,
  options: MirrorOptions,
  command: Command,
): Promise<void> {
  // click.File opened SOURCE before the command ran, so a missing file is
  // reported before an unknown PR.
  const text = await readSource(command, source);
  const pr = requirePR(prId);
  const dryRun = Boolean(options.dryRun);

  let items: MirrorItem[];
  let skipped: Skipped[];
  try {
    [items, skipped] = plan(parsePayload(text));
  } catch (e) {
    if (!(e instanceof PayloadError)) throw e;
    fail(`Couldn't read GitHub JSON: ${escape(e.message)}`);
  }

  if (!isRepoAvailable(pr.repo_path)) {
    fail(`Not a git repository: ${escape(path.resolve(pr.repo_path))}`);
  }
  const changed = new Set(
    execFileSync(
      'git',
      ['diff', '--no-renames', '--name-only', `${pr.base_commit}...${pr.head_commit}`],
      { cwd: pr.repo_path, encoding: 'utf-8', maxBuffer: 50 * 1024 * 1024 },
    )
      .split('\n')
      .filter(Boolean),
  );

  // source_url -> local comment uuid, for what's already here and for what
  // this run adds; and GitHub id -> source_url, to find a reply's thread.
  const mirrored = getMirroredSourceUrls(pr.uuid);
  const urlById = new Map(items.map((item) => [item.sourceId, item.sourceUrl]));
  const added: Entry[] = [];
  let already = 0;

  for (const item of items) {
    if (mirrored.has(item.sourceUrl)) {
      already += 1;
      continue;
    }
    const authorId = dryRun ? undefined : ensureAuthor(item.authorKind, item.author).id;

    const entry: Entry = { type: item.kind, author: item.author, orphaned: false };
    if (item.kind === 'reply') {
      const thread = mirrored.get(urlById.get(item.inReplyTo!) ?? '');
      if (!thread) {
        skipped.push({
          sourceUrl: item.sourceUrl,
          reason: "its thread's first comment wasn't given",
        });
        continue;
      }
      entry.comment_uuid = thread;
      if (!dryRun) {
        entry.reply_uuid = addReply(thread, item.body, { authorId, sourceUrl: item.sourceUrl });
      }
      mirrored.set(item.sourceUrl, thread);
    } else {
      let commentUuid = '(dry run)';
      if (item.kind === 'line') {
        const anchor = placeMirroredLine(pr, changed, item);
        entry.orphaned = anchor === null;
        entry.location =
          `${item.path}:${item.startLine}` +
          (item.endLine !== item.startLine ? `-${item.endLine}` : '');
        if (!dryRun) {
          commentUuid = addComment(
            pr.uuid,
            item.path!,
            item.startLine!,
            item.body,
            item.lineType,
            item.endLine,
            null,
            CommentTargetType.Line,
            anchor,
            null,
            null,
            MODE_CHOICES[options.mode],
            null,
            undefined,
            {
              authorId,
              sourceUrl: item.sourceUrl,
              status:
                anchor === null ? CommentRelocationStatus.Orphaned : CommentRelocationStatus.Active,
            },
          );
        }
      } else if (!dryRun) {
        commentUuid = addComment(
          pr.uuid,
          '',
          0,
          item.body,
          LineType.New,
          0,
          null,
          CommentTargetType.ReviewSummary,
          null,
          null,
          null,
          MODE_CHOICES[options.mode],
          item.reviewAction ?? null,
          undefined,
          { authorId, sourceUrl: item.sourceUrl },
        );
      }
      entry.comment_uuid = commentUuid;
      mirrored.set(item.sourceUrl, commentUuid);
    }
    entry.source_url = item.sourceUrl;
    added.push(entry);
  }

  if (options.format === 'json') {
    printRaw(
      JSON.stringify(
        {
          dry_run: dryRun,
          added,
          already_mirrored: already,
          skipped: skipped.map((s) => ({ source_url: s.sourceUrl, reason: s.reason })),
        },
        null,
        2,
      ),
    );
    return;
  }

  const verb = dryRun ? 'Would mirror' : 'Mirrored';
  print(
    `[green]${verb} ${added.length} comment(s)[/green]` +
      `[dim], ${already} already mirrored, ${skipped.length} skipped[/dim]`,
  );
  for (const entry of added) {
    const where =
      entry.location ??
      (entry.type === 'reply' ? `reply on ${entry.comment_uuid}` : 'PR conversation');
    const orphanNote = entry.orphaned ? ' [yellow]\\[orphaned][/yellow]' : '';
    print(`  ${escape(where)}${orphanNote} [dim]· ${escape(entry.author)}[/dim]`);
  }
  for (const skip of skipped) {
    print(`  [yellow]skipped[/yellow] ${escape(skip.sourceUrl)}: ${escape(skip.reason)}`);
  }
}

export function register(program: Command): void {
  program
    .command('mirror')
    .summary('Copy comments from a GitHub PR into a local PR.')
    .description(
      `Copy comments from a GitHub PR into a local PR.

Reads GitHub REST API JSON from SOURCE (default: stdin) - review comments,
reviews and/or conversation comments, any mix, as \`gh api --paginate\`
prints them:

  { gh api --paginate repos/O/R/pulls/N/comments
    gh api --paginate repos/O/R/pulls/N/reviews
    gh api --paginate repos/O/R/issues/N/comments
  } | claude-reviewer mirror <pr-id>

Safe to re-run: anything already mirrored (matched by its GitHub URL) is
skipped, so only new comments and replies are added. Authors are
registered as "github:<login>" (kind agent for a GitHub bot). A line
comment that doesn't fit this PR's diff - outdated on GitHub, or the
local branch differs - is kept, marked orphaned. Resolved state isn't
mirrored; GitHub's REST API doesn't expose it.`,
    )
    .argument('<pr_id>')
    .argument('[source]', 'File to read GitHub JSON from, or - for stdin', '-')
    .addOption(
      new Option('--mode <mode>', 'How mirrored comments should be handled')
        .choices(Object.keys(MODE_CHOICES))
        .default('fix'),
    )
    .option('--dry-run', 'Show what would be mirrored without writing it')
    .addOption(new Option('-f, --format <format>').choices(['text', 'json']).default('text'))
    .action((prId: string, source: string, options: MirrorOptions, command: Command) =>
      mirror(prId, source, options, command),
    );
}
