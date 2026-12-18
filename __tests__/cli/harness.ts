// Shared setup for the CLI tests. Each test file that imports this runs the
// CLI in-process against a temp SQLite database (DATABASE_PATH, which
// lib/database.ts resolves on every getDatabase() call) and captures its
// output. Test files must declare `// @vitest-environment node`.
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterAll, afterEach, beforeEach } from 'vitest';

import { setCwd } from '../../cli/context';
import { run } from '../../cli/index';
import { setInputSource, setOutputSink } from '../../cli/output';
import { closeDatabase } from '../../lib/database';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-reviewer-cli-test-'));
const originalHome = process.env.HOME;

// Every test gets a fresh database and HOME (pid files, ~/.claude/skills).
beforeEach(() => {
  const dir = fs.mkdtempSync(path.join(tempRoot, 'case-'));
  process.env.DATABASE_DIR = dir;
  process.env.DATABASE_PATH = path.join(dir, 'data.db');
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  process.env.HOME = home;
});

afterEach(() => {
  closeDatabase();
  setCwd(null);
  process.env.HOME = originalHome;
});

afterAll(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

export interface CliResult {
  code: number;
  /** Everything the command printed, without styling. */
  output: string;
}

export type RunOptions = {
  /** Directory the command runs in (default: the test process's cwd). */
  cwd?: string;
  /** Answers to confirm() prompts, in order; null is stdin ending without one. A prompt
   * with no answer left fails the test. */
  answers?: (string | null)[];
  /** What the command reads from stdin. */
  stdin?: string;
};

/** Run the CLI with `args` and return its exit code and output. */
export async function runCli(args: string[], options: RunOptions = {}): Promise<CliResult> {
  let output = '';
  const answers = [...(options.answers ?? [])];
  const restoreOutput = setOutputSink({ write: (text) => (output += text), color: false });
  const restoreInput = setInputSource({
    async readLine(prompt) {
      output += prompt;
      const answer = answers.shift();
      if (answer === undefined) throw new Error(`Unexpected prompt: ${prompt}`);
      if (answer !== null) output += answer + '\n';
      return answer;
    },
    async readAll() {
      return options.stdin ?? '';
    },
  });
  setCwd(options.cwd ?? null);
  try {
    const code = await run(args);
    return { code, output };
  } finally {
    restoreOutput();
    restoreInput();
  }
}

/** Collapse whitespace, for asserting on output whose line breaks don't matter. */
export function flat(text: string): string {
  return text.split(/\s+/).filter(Boolean).join(' ');
}

/** Run git in `cwd` and return its trimmed output. */
export function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf-8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  }).trim();
}

/** A new git repo on `main` with one commit (README.md). */
export function makeRepo(): string {
  const dir = fs.mkdtempSync(path.join(tempRoot, 'repo-'));
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'user.name', 'Test']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  writeFile(dir, 'README.md', '# Test\n');
  commitAll(dir, 'Initial commit');
  return fs.realpathSync(dir);
}

/** Write a file (creating directories) inside `repo`. */
export function writeFile(repo: string, file: string, content: string): void {
  const full = path.join(repo, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

/** Stage everything and commit; returns the new commit's sha. */
export function commitAll(repo: string, message: string): string {
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', message]);
  return git(repo, ['rev-parse', 'HEAD']);
}
