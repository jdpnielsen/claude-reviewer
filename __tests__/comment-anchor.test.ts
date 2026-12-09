// @vitest-environment node
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { captureAnchor } from '../lib/comment-anchor';

const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-reviewer-anchor-test-'));
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf-8' }).trim();

let head: string;

beforeAll(() => {
  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\ntwo\nthree\nfour\nfive\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  head = git('rev-parse', 'HEAD');
});

afterAll(() => {
  fs.rmSync(repo, { recursive: true, force: true });
});

describe('captureAnchor', () => {
  test('returns the line and up to 3 lines of context on each side', () => {
    expect(captureAnchor(repo, head, 'a.txt', 4)).toEqual({
      content: 'four',
      contextBefore: 'one\ntwo\nthree',
      contextAfter: 'five',
    });
  });

  test('returns null for the line after a trailing newline', () => {
    expect(captureAnchor(repo, head, 'a.txt', 5)).not.toBeNull();
    expect(captureAnchor(repo, head, 'a.txt', 6)).toBeNull();
  });

  test('returns null for a missing file or a line before the first', () => {
    expect(captureAnchor(repo, head, 'missing.txt', 1)).toBeNull();
    expect(captureAnchor(repo, head, 'a.txt', 0)).toBeNull();
  });
});
