/**
 * Reviewed-file marks across rebases that leave a file's changes the same:
 * a real temp git repo plus an isolated test database.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const testDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-reviewer-marks-test-'));
process.env.DATABASE_DIR = testDbDir;
process.env.DATABASE_PATH = path.join(testDbDir, 'test.db');

import { relocateComments } from '../lib/comment-relocation';
import { closeDatabase, createPR, getReviewedFiles, setReviewedFile } from '../lib/database';
import { getBlobHash } from '../lib/git';
import { filePatchHashes, sameChanges } from '../lib/patch-hash';
import { commitFilePaths } from '../lib/reviewed-cascade';
import {
  commitFileChanges,
  isMarkCurrent,
  markHash,
  prefetchFileChanges,
  rangeFileChanges,
} from '../lib/reviewed-marks';

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf-8' }).trim();
}

const lines = (n: number, edit: Record<number, string> = {}) =>
  Array.from({ length: n }, (_, i) => edit[i + 1] ?? `line ${i + 1}`).join('\n') + '\n';

const diff = (hunk: string, body: string) =>
  [
    'diff --git a/f.txt b/f.txt',
    'index 1111111..2222222 100644',
    '--- a/f.txt',
    '+++ b/f.txt',
    hunk,
    body,
  ].join('\n');

describe('filePatchHashes', () => {
  test('ignores line numbers, blob hashes and whitespace', () => {
    const a = diff('@@ -1,3 +1,3 @@', ' one\n-two\n+TWO\n three');
    const b = diff('@@ -10,3 +10,3 @@ fn', ' one\n-two\n+  TWO\n three').replace(
      '1111111..2222222',
      '3333333..4444444',
    );
    expect(filePatchHashes(a).get('f.txt')).toBe(filePatchHashes(b).get('f.txt'));
  });

  test('tells different changes apart', () => {
    const a = diff('@@ -1,3 +1,3 @@', ' one\n-two\n+TWO\n three');
    const b = diff('@@ -1,3 +1,3 @@', ' one\n-two\n+2\n three');
    expect(filePatchHashes(a).get('f.txt')).not.toBe(filePatchHashes(b).get('f.txt'));
  });
});

describe('sameChanges', () => {
  const a = diff('@@ -1,3 +1,3 @@', ' one\n-two\n+TWO\n three');

  test('ignores line numbers and blob hashes', () => {
    const moved = diff('@@ -10,3 +10,3 @@ fn', ' one\n-two\n+TWO\n three').replace(
      '1111111..2222222',
      '3333333..4444444',
    );
    expect(sameChanges(a, moved)).toBe(true);
    expect(sameChanges(a, `${a}\n`)).toBe(true);
  });

  test('tells a whitespace change apart', () => {
    expect(sameChanges(a, diff('@@ -1,3 +1,3 @@', ' one\n-two\n+  TWO\n three'))).toBe(false);
  });

  test('tells different changes apart', () => {
    expect(sameChanges(a, diff('@@ -1,3 +1,3 @@', ' one\n-two\n+2\n three'))).toBe(false);
  });

  test('tells a diff with another file apart', () => {
    expect(sameChanges(a, `${a}\n${a.replaceAll('f.txt', 'g.txt')}`)).toBe(false);
  });
});

describe('reviewed marks across a rebase', () => {
  let repoDir: string;
  let base: string;

  function commit(files: Record<string, string>, message: string): string {
    for (const [file, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(repoDir, file), content);
      runGit(repoDir, ['add', file]);
    }
    runGit(repoDir, ['commit', '-q', '-m', message]);
    return runGit(repoDir, ['rev-parse', 'HEAD']);
  }

  beforeEach(() => {
    repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-reviewer-marks-repo-'));
    runGit(repoDir, ['init', '-q', '-b', 'main']);
    runGit(repoDir, ['config', 'user.email', 'test@example.com']);
    runGit(repoDir, ['config', 'user.name', 'Test User']);
    runGit(repoDir, ['config', 'commit.gpgSign', 'false']);
    base = commit({ 'f.txt': lines(20), 'g.txt': lines(5) }, 'base');
  });

  afterEach(() => {
    fs.rmSync(repoDir, { recursive: true, force: true });
  });

  afterAll(() => {
    closeDatabase();
    fs.rmSync(testDbDir, { recursive: true, force: true });
  });

  test('keeps marks current after a rebase onto a base that changed the same file', () => {
    runGit(repoDir, ['checkout', '-q', '-b', 'feature']);
    const oldHead = commit({ 'f.txt': lines(20, { 15: 'changed' }) }, 'change f');

    const pr = createPR(repoDir, 'PR', 'main', 'feature', base, oldHead, 'd');
    setReviewedFile(pr, 'f.txt', oldHead, markHash(repoDir, base, oldHead, oldHead, 'f.txt'));
    setReviewedFile(pr, 'f.txt', null, markHash(repoDir, base, oldHead, null, 'f.txt'));

    // main gains a line at the top of f.txt, far from the PR's change.
    runGit(repoDir, ['checkout', '-q', 'main']);
    const newBase = commit({ 'f.txt': `new first line\n${lines(20)}` }, 'main moves on');
    runGit(repoDir, ['checkout', '-q', 'feature']);
    runGit(repoDir, ['rebase', '-q', 'main']);
    const newHead = runGit(repoDir, ['rev-parse', 'HEAD']);
    expect(getBlobHash(repoDir, newHead, 'f.txt')).not.toBe(getBlobHash(repoDir, oldHead, 'f.txt'));

    relocateComments(pr, repoDir, base, oldHead, newBase, newHead);

    const marks = getReviewedFiles(pr);
    expect(marks.map((m) => m.commit_sha).sort()).toEqual([newHead, null].sort());
    for (const mark of marks) {
      expect(isMarkCurrent(repoDir, newBase, newHead, mark)).toBe(true);
    }
  });

  test('converts blob-hash marks that were current, so they survive the same rebase', () => {
    runGit(repoDir, ['checkout', '-q', '-b', 'feature']);
    const oldHead = commit({ 'f.txt': lines(20, { 15: 'changed' }) }, 'change f');

    const pr = createPR(repoDir, 'PR', 'main', 'feature', base, oldHead, 'd');
    const blob = getBlobHash(repoDir, oldHead, 'f.txt')!;
    setReviewedFile(pr, 'f.txt', oldHead, blob);
    setReviewedFile(pr, 'f.txt', null, blob);

    runGit(repoDir, ['checkout', '-q', 'main']);
    const newBase = commit({ 'f.txt': `new first line\n${lines(20)}` }, 'main moves on');
    runGit(repoDir, ['checkout', '-q', 'feature']);
    runGit(repoDir, ['rebase', '-q', 'main']);
    const newHead = runGit(repoDir, ['rev-parse', 'HEAD']);

    relocateComments(pr, repoDir, base, oldHead, newBase, newHead);

    for (const mark of getReviewedFiles(pr)) {
      expect(mark.content_hash).toMatch(/^patch:/);
      expect(mark.diff).toContain('+changed');
      expect(isMarkCurrent(repoDir, newBase, newHead, mark)).toBe(true);
    }
  });

  test('keeps the diff a mark was made on when it moves the mark', () => {
    runGit(repoDir, ['checkout', '-q', '-b', 'feature']);
    const oldHead = commit({ 'f.txt': lines(20, { 15: 'changed' }) }, 'change f');
    const pr = createPR(repoDir, 'PR', 'main', 'feature', base, oldHead, 'd');
    setReviewedFile(pr, 'f.txt', oldHead, 'patch:x', 'the diff when marked');

    runGit(repoDir, ['commit', '-q', '--amend', '-m', 'change f, reworded']);
    const newHead = runGit(repoDir, ['rev-parse', 'HEAD']);

    relocateComments(pr, repoDir, base, oldHead, base, newHead);

    const [mark] = getReviewedFiles(pr);
    expect([mark.commit_sha, mark.diff]).toEqual([newHead, 'the diff when marked']);
  });

  test('leaves a mark not current when the changes in the file differ', () => {
    runGit(repoDir, ['checkout', '-q', '-b', 'feature']);
    const oldHead = commit({ 'f.txt': lines(20, { 15: 'changed' }) }, 'change f');
    const pr = createPR(repoDir, 'PR', 'main', 'feature', base, oldHead, 'd');
    setReviewedFile(pr, 'f.txt', null, markHash(repoDir, base, oldHead, null, 'f.txt'));

    const newHead = commit({ 'f.txt': lines(20, { 15: 'changed again' }) }, 'change f more');

    relocateComments(pr, repoDir, base, oldHead, base, newHead);

    const [mark] = getReviewedFiles(pr);
    expect(isMarkCurrent(repoDir, base, newHead, mark)).toBe(false);
  });

  test("moves each file's mark to the part of a split commit that took its changes", () => {
    runGit(repoDir, ['checkout', '-q', '-b', 'feature']);
    const oldHead = commit(
      { 'f.txt': lines(20, { 15: 'changed' }), 'g.txt': lines(5, { 2: 'changed' }) },
      'change f and g',
    );
    const pr = createPR(repoDir, 'PR', 'main', 'feature', base, oldHead, 'd');
    for (const file of ['f.txt', 'g.txt']) {
      setReviewedFile(pr, file, oldHead, markHash(repoDir, base, oldHead, oldHead, file));
    }

    // Split in two. The first part keeps the message, so it matches the old
    // commit by message - g.txt's mark still has to go to the second part.
    runGit(repoDir, ['reset', '-q', '--hard', base]);
    const partF = commit({ 'f.txt': lines(20, { 15: 'changed' }) }, 'change f and g');
    const partG = commit({ 'g.txt': lines(5, { 2: 'changed' }) }, 'change g');

    relocateComments(pr, repoDir, base, oldHead, base, partG);

    const marks = getReviewedFiles(pr);
    expect(Object.fromEntries(marks.map((m) => [m.file_path, m.commit_sha]))).toEqual({
      'f.txt': partF,
      'g.txt': partG,
    });
    for (const mark of marks) {
      expect(isMarkCurrent(repoDir, base, partG, mark)).toBe(true);
    }
  });
});

describe('prefetchFileChanges', () => {
  let repoDir: string;
  let base: string;
  let head: string;

  beforeEach(() => {
    repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-reviewer-prefetch-repo-'));
    runGit(repoDir, ['init', '-q', '-b', 'main']);
    runGit(repoDir, ['config', 'user.email', 'test@example.com']);
    runGit(repoDir, ['config', 'user.name', 'Test User']);
    runGit(repoDir, ['config', 'commit.gpgSign', 'false']);
    fs.writeFileSync(path.join(repoDir, 'f.txt'), lines(3));
    runGit(repoDir, ['add', 'f.txt']);
    runGit(repoDir, ['commit', '-q', '-m', 'base']);
    base = runGit(repoDir, ['rev-parse', 'HEAD']);
    fs.writeFileSync(path.join(repoDir, 'f.txt'), lines(3, { 2: 'changed' }));
    fs.writeFileSync(path.join(repoDir, 'g.txt'), 'g\n');
    runGit(repoDir, ['add', 'f.txt', 'g.txt']);
    runGit(repoDir, ['commit', '-q', '-m', 'change f, add g']);
    head = runGit(repoDir, ['rev-parse', 'HEAD']);
  });

  afterEach(() => {
    fs.rmSync(repoDir, { recursive: true, force: true });
  });

  test('reads the changes that commitFileChanges and rangeFileChanges then return without git', async () => {
    const missing = 'f'.repeat(40);
    await prefetchFileChanges(repoDir, base, head, [head, null, head, missing]);
    // With .git gone, every git command fails, so only a cached result is
    // returned.
    fs.renameSync(path.join(repoDir, '.git'), path.join(repoDir, 'moved.git'));

    expect([...commitFileChanges(repoDir, head).keys()]).toEqual(['f.txt', 'g.txt']);
    expect([...rangeFileChanges(repoDir, base, head).keys()]).toEqual(['f.txt', 'g.txt']);
    expect(commitFilePaths(repoDir, head)).toEqual(['f.txt', 'g.txt']);
    // The missing commit's diff failed, and nothing was cached for it.
    expect(commitFilePaths(repoDir, missing)).toEqual([]);
  });

  test('matches what commitFileChanges reads itself', async () => {
    const expected = commitFileChanges(repoDir, head);
    const otherDir = `${repoDir}-copy`;
    fs.cpSync(repoDir, otherDir, { recursive: true });
    try {
      await prefetchFileChanges(otherDir, base, head, [head]);
      expect(commitFileChanges(otherDir, head)).toEqual(expected);
    } finally {
      fs.rmSync(otherDir, { recursive: true, force: true });
    }
  });
});
