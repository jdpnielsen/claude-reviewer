import path from 'path';

import { getPRByUuid, type PullRequest } from '../lib/database';
import { print, readLine } from './output';

/** Thrown to end a command with an exit code, in place of sys.exit(). */
export class CliExit extends Error {
  constructor(public readonly code: number) {
    super(`exit ${code}`);
  }
}

/** End the command with `code`. */
export function exit(code: number): never {
  throw new CliExit(code);
}

/** Print `[red]Error: <message>[/red]` and exit 1. */
export function fail(message: string): never {
  print(`[red]Error: ${message}[/red]`);
  exit(1);
}

/** Ask a yes/no question, as click.confirm did: `[y/N]`, default no.
 * `skipFlag` is the option that skips the question, such as `--yes`; when
 * stdin ends without an answer, the command fails with an error that
 * includes it. */
export async function confirm(question: string, skipFlag: string): Promise<boolean> {
  const answer = await readLine(`${question} [y/N]: `);
  if (answer === null) {
    print('');
    fail(`stdin ended without an answer. Pass ${skipFlag} to run without the question.`);
  }
  const normalized = answer.trim().toLowerCase();
  return normalized === 'y' || normalized === 'yes';
}

// The working directory commands resolve relative paths against. Tests set
// it instead of calling process.chdir(), which vitest workers don't allow.
let cwdOverride: string | null = null;

export function setCwd(dir: string | null): void {
  cwdOverride = dir;
}

export function getCwd(): string {
  return cwdOverride ?? process.cwd();
}

/** Resolve a `--repo` option (default ".") to an absolute path. */
export function resolveRepo(repo: string | undefined): string {
  return path.resolve(getCwd(), repo ?? '.');
}

/** The PR with this UUID, or print `Error: PR '<id>' not found` and exit 1. */
export function requirePR(prId: string): PullRequest {
  const pr = getPRByUuid(prId);
  if (!pr) fail(`PR '${prId}' not found`);
  return pr;
}

export const DEFAULT_PORT = 41729;

/** The review URL for a PR, or the dashboard URL if no PR is given. */
export function getReviewUrl(prUuid?: string | null, port: number = DEFAULT_PORT): string {
  const host = process.env.CLAUDE_REVIEWER_HOST || 'localhost';
  const base = `http://${host}:${port}`;
  return prUuid ? `${base}/prs/${prUuid}` : base;
}

/** The root of the claude-reviewer clone this CLI runs from. */
export const REPO_ROOT = path.resolve(__dirname, '..');

/** Parse an integer option, as click's `type=int` did. */
export function parseIntOption(value: string): number {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || String(parsed) !== value.trim()) {
    throw new Error(`'${value}' is not a valid integer.`);
  }
  return parsed;
}
