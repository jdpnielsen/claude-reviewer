import { Option, type Command } from 'commander';

import { getComments, getPRByUuid } from '../../lib/database';
import { PullRequestStatus } from '../../lib/enum';
import { printComment } from '../comment-format';
import { exit, parseIntOption, requirePR } from '../context';
import { escape, print } from '../output';

const UNTIL_CHOICES = ['approved', 'changes_requested', 'feedback_given', 'pending', 'any_change'];

// GitHub-style status colors
const STATUS_COLORS: Record<string, string> = {
  approved: '#3fb950',
  changes_requested: '#f85149',
  pending: '#d29922',
};

/** Print the PR's unresolved comments under `heading`, if it has any. */
function printUnresolvedComments(prId: string, heading: (count: number) => string): void {
  const comments = getComments(prId, { unresolvedOnly: true });
  if (comments.length === 0) return;
  print(heading(comments.length));
  for (const c of comments) {
    printComment(c);
    print();
  }
}

interface WatchOptions {
  until: string;
  interval: number;
  timeout: number;
}

export function register(program: Command): void {
  program
    .command('watch')
    .description(
      'Watch a PR and wait for status changes.\n\n' +
        'Useful for waiting after creating a PR to see reviewer feedback.\n\n' +
        'The default --until feedback_given waits for either approval or changes_requested.',
    )
    .argument('<pr_id>')
    .addOption(
      new Option(
        '-u, --until <status>',
        'Wait until this status (feedback_given = approved or changes_requested)',
      )
        .choices(UNTIL_CHOICES)
        .default('feedback_given'),
    )
    .option('-i, --interval <seconds>', 'Polling interval in seconds', parseIntOption, 2)
    .option('-t, --timeout <seconds>', 'Timeout in seconds (0 = no timeout)', parseIntOption, 0)
    .action(async (prId: string, options: WatchOptions) => {
      const { until, interval, timeout } = options;
      const pr = requirePR(prId);
      const initialStatus = pr.status;
      const initialUpdated = pr.updated_at;

      print(`[bold]Watching PR #${escape(prId)}[/bold]`);
      print(`Current status: [yellow]${initialStatus}[/yellow]`);
      print(`Waiting for: [cyan]${until}[/cyan]`);
      print(`[dim]Polling every ${interval}s... (Ctrl+C to stop)[/dim]\n`);

      const startTime = Date.now();

      // Ctrl+C ends the wait with exit code 0.
      let onInterrupt: () => void = () => {};
      const interrupted = new Promise<'interrupted'>((resolve) => {
        onInterrupt = () => resolve('interrupted');
      });
      process.on('SIGINT', onInterrupt);
      let timer: ReturnType<typeof setTimeout> | undefined;

      try {
        for (;;) {
          const slept = await Promise.race([
            new Promise<'slept'>((resolve) => {
              timer = setTimeout(() => resolve('slept'), interval * 1000);
            }),
            interrupted,
          ]);
          if (slept === 'interrupted') {
            print('\n[yellow]Stopped watching[/yellow]');
            exit(0);
          }

          const elapsed = Math.floor((Date.now() - startTime) / 1000);
          if (timeout > 0 && elapsed > timeout) {
            print('[yellow]Timeout reached[/yellow]');
            exit(1);
          }

          const current = getPRByUuid(prId);
          if (!current) {
            print('[red]PR no longer exists[/red]');
            exit(1);
          }
          const currentStatus = current.status;

          if (until === 'any_change') {
            if (currentStatus !== initialStatus || current.updated_at !== initialUpdated) {
              print('[green]✓ Change detected![/green]');
              print(`Status: [bold]${currentStatus}[/bold]`);
              printUnresolvedComments(
                prId,
                (count) => `\n[bold]Unresolved comments (${count}):[/bold]\n`,
              );
              exit(0);
            }
          } else if (until === 'feedback_given') {
            if (
              currentStatus === PullRequestStatus.Approved ||
              currentStatus === PullRequestStatus.ChangesRequested
            ) {
              if (currentStatus === PullRequestStatus.Approved) {
                print('[#3fb950]✓ PR approved![/#3fb950]');
              } else {
                print('[#f85149]✓ Changes requested[/#f85149]');
                printUnresolvedComments(prId, () => '\n[bold]Review comments:[/bold]\n');
              }
              exit(0);
            }
          } else if (currentStatus === until) {
            const color = STATUS_COLORS[until] ?? 'white';
            print(`[${color}]✓ PR is now ${until}![/${color}]`);
            if (until === PullRequestStatus.ChangesRequested) {
              printUnresolvedComments(prId, () => '\n[bold]Review comments:[/bold]\n');
            }
            exit(0);
          }
        }
      } finally {
        clearTimeout(timer);
        process.off('SIGINT', onInterrupt);
      }
    });
}
