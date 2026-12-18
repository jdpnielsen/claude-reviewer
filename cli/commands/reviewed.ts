import { Command, Option } from 'commander';

import type { PullRequest } from '../../lib/database';
import { PullRequestStatus } from '../../lib/enum';
import { isRepoAvailable } from '../../lib/git';
import {
  markChange,
  markCommitMessageReviewed,
  markCommitReviewed,
  markFileReviewed,
} from '../../lib/reviewed-marks';
import { shortSha } from '../../lib/short-sha';
import {
  listPRCommits,
  listStaleMarks,
  type PRCommit,
  type StaleFileMark,
  type StaleMessageMark,
} from '../../lib/stale-marks';
import { fail, requirePR } from '../context';
import { escape, print, printRaw } from '../output';

function requireRepo(pr: PullRequest): void {
  if (!isRepoAvailable(pr.repo_path)) {
    fail(`The PR's repo is not available: ${escape(pr.repo_path)}`);
  }
}

/** The PR commit `sha` (a full sha or a prefix of one) names. */
function resolveCommit(commits: PRCommit[], sha: string): PRCommit {
  const found = commits.filter((c) => c.sha.startsWith(sha));
  if (found.length === 0) fail(`'${escape(sha)}' is not a commit of this PR`);
  if (found.length > 1) fail(`'${escape(sha)}' matches more than one commit of this PR`);
  return found[0];
}

function scopeLabel(commitSha: string | null, subject: string | null): string {
  if (commitSha === null) return "the PR's diff";
  const short = shortSha(commitSha);
  return subject ? `${short} (${escape(subject)})` : short;
}

function printThenAndNow(
  reviewed: string | null,
  current: string | null,
  missingReviewed: string,
  missingCurrent: string,
): void {
  print('[dim]-- when marked --[/dim]');
  if (reviewed === null) print(`[dim]${missingReviewed}[/dim]`);
  else printRaw(reviewed);
  print('[dim]-- now --[/dim]');
  if (current === null) print(`[dim]${missingCurrent}[/dim]`);
  else printRaw(current);
}

function printStaleFile(mark: StaleFileMark): void {
  print(
    `\n[yellow]${escape(mark.filePath)}[/yellow] on ${scopeLabel(mark.commitSha, mark.subject)}` +
      ` [dim]marked ${escape(mark.markedAt)}[/dim]`,
  );
  printThenAndNow(
    mark.reviewed,
    mark.current,
    '(not recorded: marked before claude-reviewer stored the diff)',
    mark.inPR ? '(no longer changed here)' : '(the commit is no longer in the PR)',
  );
}

function printStaleMessage(mark: StaleMessageMark): void {
  print(
    `\n[yellow]Commit message[/yellow] of ${scopeLabel(mark.commitSha, mark.subject)}` +
      ` [dim]marked ${escape(mark.markedAt)}[/dim]`,
  );
  printThenAndNow(
    mark.reviewed,
    mark.current,
    '(not recorded: marked before claude-reviewer stored the message)',
    '(the commit is no longer in the PR)',
  );
}

/**
 * Print the PR's reviewed marks that no longer match what they were made on,
 * each with the diff (or commit message) then and now.
 */
function sinceReviewed(prId: string, commit: string | undefined, format: string): void {
  const pr = requirePR(prId);
  requireRepo(pr);
  const stale = listStaleMarks(pr, (sha) =>
    commit === undefined ? true : sha !== null && sha.startsWith(commit),
  );

  if (format === 'json') {
    printRaw(JSON.stringify(stale, null, 2));
    return;
  }
  if (!stale.files.length && !stale.messages.length) {
    print(`[green]Every reviewed mark is current[/green] (${stale.currentCount})`);
    return;
  }
  print(
    `${stale.files.length + stale.messages.length} reviewed marks are no longer current; ` +
      `${stale.currentCount} still are`,
  );
  stale.files.forEach(printStaleFile);
  stale.messages.forEach(printStaleMessage);
}

interface MarkOptions {
  commit?: string;
  message?: boolean;
  stale?: boolean;
}

/** Mark files, a commit's message, or a whole commit reviewed. */
function markReviewed(prId: string, files: string[], options: MarkOptions): void {
  const pr = requirePR(prId);
  if (pr.status === PullRequestStatus.Merged || pr.status === PullRequestStatus.Closed) {
    fail(`PR '${escape(prId)}' is already ${pr.status}`);
  }
  requireRepo(pr);

  if (options.stale) {
    if (files.length || options.message) fail('--stale re-marks every stale mark: name no files');
    remarkStale(pr, options.commit);
    return;
  }

  const commit = options.commit ? resolveCommit(listPRCommits(pr), options.commit) : null;
  if (options.message && !commit) fail('--message needs --commit');
  if (!files.length && !commit) fail('Name the files to mark, or a commit with --commit');

  if (commit && !files.length && !options.message) {
    const marked = markCommitReviewed(pr, commit.sha);
    print(
      `[green]Marked ${scopeLabel(commit.sha, commit.message)} reviewed[/green]: its message` +
        (marked.length ? ` and ${escape(marked.join(', '))}` : ''),
    );
    return;
  }

  const sha = commit?.sha ?? null;
  const unchanged = files.filter(
    (file) => !markChange(pr.repo_path, pr.base_commit, pr.head_commit, sha, file),
  );
  if (unchanged.length) {
    fail(
      `${scopeLabel(sha, commit?.message ?? null)} doesn't change ${escape(unchanged.join(', '))}`,
    );
  }
  for (const file of files) markFileReviewed(pr, file, sha);
  if (options.message) markCommitMessageReviewed(pr, sha!);

  const what = [...(options.message ? ['its message'] : []), ...files.map(escape)];
  print(
    `[green]Marked reviewed on ${scopeLabel(sha, commit?.message ?? null)}[/green]: ` +
      what.join(', '),
  );
}

/** Re-mark each stale mark, on `commit` only when given, that still has changes to mark. */
function remarkStale(pr: PullRequest, commit: string | undefined): void {
  const stale = listStaleMarks(pr, (sha) =>
    commit === undefined ? true : sha !== null && sha.startsWith(commit),
  );
  let marked = 0;
  for (const mark of stale.files) {
    if (mark.current === null) {
      print(
        `[yellow]Skipped[/yellow] ${escape(mark.filePath)} on ` +
          `${scopeLabel(mark.commitSha, mark.subject)}: no changes to mark`,
      );
      continue;
    }
    markFileReviewed(pr, mark.filePath, mark.commitSha);
    print(`Marked ${escape(mark.filePath)} on ${scopeLabel(mark.commitSha, mark.subject)}`);
    marked++;
  }
  for (const mark of stale.messages) {
    if (!mark.inPR || !markCommitMessageReviewed(pr, mark.commitSha)) {
      print(
        `[yellow]Skipped[/yellow] the message of ${scopeLabel(mark.commitSha, mark.subject)}: ` +
          'the commit is no longer in the PR',
      );
      continue;
    }
    print(`Marked the message of ${scopeLabel(mark.commitSha, mark.subject)}`);
    marked++;
  }
  print(
    marked
      ? `[green]Re-marked ${marked} reviewed[/green]`
      : '[green]No stale marks to re-mark[/green]',
  );
}

export function register(program: Command): void {
  program
    .command('since-reviewed')
    .description(
      "List the PR's reviewed marks that no longer match the changes they were made on, " +
        'with the diff (or commit message) then and now. A mark is on one commit, or on ' +
        "the PR's whole diff.",
    )
    .argument('<pr_id>')
    .option('-c, --commit <sha>', 'Only marks on this commit (a sha or a prefix of one)')
    .addOption(new Option('-f, --format <format>').choices(['text', 'json']).default('text'))
    .action((prId: string, options: { commit?: string; format: string }) =>
      sinceReviewed(prId, options.commit, options.format),
    );

  program
    .command('mark-reviewed')
    .description(
      "Mark files reviewed, on one commit (--commit) or on the PR's whole diff, as the web " +
        "UI's Reviewed toggle does. With --commit and no files, marks the whole commit: its " +
        'message and every file it changes. --message marks its message. --stale re-marks ' +
        'every mark `since-reviewed` lists.\n\n' +
        "Marking is the reviewer's call: mark only when the user asked you to, e.g. to " +
        're-apply marks an update left stale once you have checked `since-reviewed`.',
    )
    .argument('<pr_id>')
    .argument('[files...]')
    .option('-c, --commit <sha>', 'The commit to mark on (a sha or a prefix of one)')
    .option('-m, --message', "Mark the commit's message")
    .option('--stale', 'Re-mark every mark that is no longer current (only on --commit if given)')
    .action((prId: string, files: string[], options: MarkOptions) =>
      markReviewed(prId, files, options),
    );
}
