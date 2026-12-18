/**
 * Tests for marking one change at a time reviewed (lib/diff-changes.ts,
 * lib/reviewed-changes.ts and POST /api/prs/[id]/reviewed-changes): which
 * rows make a change, and which marks stay reviewed in a new revision of
 * the PR.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const testDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-reviewer-changes-test-'));
process.env.DATABASE_DIR = testDbDir;
process.env.DATABASE_PATH = path.join(testDbDir, 'test.db');

import {
  DELETE as unmarkChangeRoute,
  POST as markChangeRoute,
} from '../app/api/prs/[id]/reviewed/change/route';
import { POST as reviewedMessageRoute } from '../app/api/prs/[id]/reviewed/message/route';
import {
  DELETE as reviewedFileDeleteRoute,
  POST as reviewedFileRoute,
} from '../app/api/prs/[id]/reviewed/route';
import { GET as prGetRoute } from '../app/api/prs/[id]/route';
import { closeDatabase, createPR, updatePRDiff } from '../lib/database';
import { changeKey, diffChanges } from '../lib/diff-changes';
import { ReviewedVia } from '../lib/enum';
import { getRefDiff } from '../lib/git';

afterAll(() => {
  closeDatabase();
  fs.rmSync(testDbDir, { recursive: true, force: true });
});

describe('diffChanges', () => {
  test('splits a hunk at each unchanged row', () => {
    const lines = ['@@ -1,6 +1,6 @@', ' a', '-b', '+B', ' c', ' d', '-e', '+E', '+F'];
    expect(diffChanges(lines)).toEqual([
      { start: 2, end: 3, text: ' a\n-b\n+B\n c' },
      { start: 6, end: 8, text: ' d\n-e\n+E\n+F' },
    ]);
  });

  test('counts a "no newline" row as part of the change before it', () => {
    const lines = ['@@ -1 +1 @@', '-a', '\\ No newline at end of file', '+a'];
    expect(diffChanges(lines)).toEqual([
      { start: 1, end: 3, text: '-a\n\\ No newline at end of file\n+a' },
    ]);
  });
});

describe('changeKey', () => {
  test('ignores whitespace but not the row prefixes', () => {
    expect(changeKey(' a\n-  b\n+B')).toBe(changeKey(' a\n-b\n+  B'));
    expect(changeKey(' a\n-b')).not.toBe(changeKey(' a\n+b'));
  });
});

describe('/api/prs/[id]/reviewed/change', () => {
  let repoDir: string;
  let baseCommit: string;

  const FILE = 'list.txt';
  const BASE_LINES = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);

  function runGit(args: string[]): string {
    return execFileSync('git', args, { cwd: repoDir, encoding: 'utf-8', stdio: 'pipe' }).trim();
  }

  function routeParams(id: string) {
    return { params: Promise.resolve({ id }) };
  }

  function postReq(id: string, body: unknown): Request {
    return new Request(`http://test/api/prs/${id}`, { method: 'POST', body: JSON.stringify(body) });
  }

  async function prJson(uuid: string) {
    const res = await prGetRoute(
      new Request(`http://test/api/prs/${uuid}`) as never,
      routeParams(uuid),
    );
    expect(res.status).toBe(200);
    return res.json();
  }

  // Commits FILE on a fresh `feature` branch from main, with line 2 and line
  // 15 replaced: two changes, far enough apart to be in separate hunks.
  function commitFeature(second: string): string {
    runGit(['checkout', '-B', 'feature', 'main']);
    const lines = [...BASE_LINES];
    lines[1] = 'line two';
    lines[14] = second;
    fs.writeFileSync(path.join(repoDir, FILE), lines.join('\n') + '\n');
    runGit(['commit', '-am', 'feature']);
    return runGit(['rev-parse', 'HEAD']);
  }

  function makePR(title: string): { uuid: string; head: string } {
    const head = commitFeature('line fifteen');
    const uuid = createPR(
      repoDir,
      title,
      'main',
      'feature',
      baseCommit,
      head,
      getRefDiff(repoDir, baseCommit, head),
    );
    return { uuid, head };
  }

  // Rewrites the feature commit with a different second change, as an amend
  // and `claude-reviewer update` would.
  function amendSecondChange(uuid: string): string {
    const head = commitFeature('line FIFTEEN');
    updatePRDiff(uuid, getRefDiff(repoDir, baseCommit, head), head, baseCommit);
    return head;
  }

  async function changeTexts(uuid: string): Promise<string[]> {
    const json = await prJson(uuid);
    const section = (json.diff as string).split('\n');
    return diffChanges(section.slice(section.findIndex((l) => l.startsWith('@@')))).map(
      (c) => c.text,
    );
  }

  async function setReviewed(uuid: string, change: string, reviewed = true) {
    const req = new Request(`http://test/api/prs/${uuid}/reviewed/change`, {
      method: reviewed ? 'POST' : 'DELETE',
      body: JSON.stringify({ filePath: FILE, commitSha: null, change }),
    });
    return (reviewed ? markChangeRoute : unmarkChangeRoute)(req as never, routeParams(uuid));
  }

  beforeAll(() => {
    repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-reviewer-changes-repo-'));
    runGit(['init']);
    runGit(['config', 'user.email', 'test@example.com']);
    runGit(['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repoDir, FILE), BASE_LINES.join('\n') + '\n');
    runGit(['add', FILE]);
    runGit(['commit', '-m', 'base']);
    runGit(['branch', '-M', 'main']);
    baseCommit = runGit(['rev-parse', 'HEAD']);
  });

  afterAll(() => {
    fs.rmSync(repoDir, { recursive: true, force: true });
  });

  test('a reviewed change stays reviewed when a new revision changes another', async () => {
    const { uuid } = makePR('keeps marks');
    const [first] = await changeTexts(uuid);

    expect((await setReviewed(uuid, first)).status).toBe(200);
    expect((await prJson(uuid)).reviewedChanges).toEqual({ [FILE]: [0] });

    amendSecondChange(uuid);
    const json = await prJson(uuid);
    expect(json.reviewedChanges).toEqual({ [FILE]: [0] });
    expect(json.reviewedFiles).toEqual([]);
  });

  test('marking every change marks the file reviewed', async () => {
    const { uuid, head } = makePR('every change');
    for (const change of await changeTexts(uuid)) await setReviewed(uuid, change);

    const json = await prJson(uuid);
    expect(json.reviewedChanges).toEqual({ [FILE]: [0, 1] });
    // The PR has one commit, so the page shows it as that commit's diff.
    expect(json.reviewedFiles).toEqual([
      expect.objectContaining({ file_path: FILE, commit_sha: head, via: ReviewedVia.Changes }),
    ]);
  });

  test("a commit whose message and every change are marked is reviewed in the PR's view", async () => {
    const first = commitFeature('line fifteen');
    fs.writeFileSync(path.join(repoDir, 'other.txt'), 'other\n');
    runGit(['add', 'other.txt']);
    runGit(['commit', '-m', 'other']);
    const head = runGit(['rev-parse', 'HEAD']);
    const uuid = createPR(
      repoDir,
      'two commits',
      'main',
      'feature',
      baseCommit,
      head,
      getRefDiff(repoDir, baseCommit, head),
    );

    for (const change of await changeTexts(uuid)) await setReviewed(uuid, change);
    await reviewedMessageRoute(postReq(uuid, { commitSha: first }) as never, routeParams(uuid));

    // The PR has two commits, so the diff shown is the whole PR's, not the
    // first commit's.
    expect((await prJson(uuid)).reviewedCommits).toEqual([first]);
  });

  test('a stale file mark keeps the changes a new revision leaves alone', async () => {
    const { uuid, head } = makePR('stale mark');
    await reviewedFileRoute(
      postReq(uuid, { filePath: FILE, commitSha: head }) as never,
      routeParams(uuid),
    );
    expect((await prJson(uuid)).reviewedChanges).toEqual({ [FILE]: [0, 1] });

    amendSecondChange(uuid);
    expect((await prJson(uuid)).reviewedChanges).toEqual({ [FILE]: [0] });
  });

  test('unmarking one change of a marked file keeps the others reviewed', async () => {
    const { uuid, head } = makePR('withdraw');
    await reviewedFileRoute(
      postReq(uuid, { filePath: FILE, commitSha: head }) as never,
      routeParams(uuid),
    );
    const [first] = await changeTexts(uuid);

    expect((await setReviewed(uuid, first, false)).status).toBe(200);
    const json = await prJson(uuid);
    expect(json.reviewedChanges).toEqual({ [FILE]: [1] });
    expect(json.reviewedFiles).toEqual([]);
  });

  test('unmarking a file reviewed by its changes withdraws them', async () => {
    const { uuid, head } = makePR('unmark');
    for (const change of await changeTexts(uuid)) await setReviewed(uuid, change);

    const res = await reviewedFileDeleteRoute(
      new Request(`http://test/api/prs/${uuid}?file=${FILE}&commit=${head}`, {
        method: 'DELETE',
      }) as never,
      routeParams(uuid),
    );
    expect(res.status).toBe(200);
    const json = await prJson(uuid);
    expect(json.reviewedChanges).toEqual({});
    expect(json.reviewedFiles).toEqual([]);
  });

  test('rejects a change the file does not have', async () => {
    const { uuid } = makePR('unknown change');
    expect((await setReviewed(uuid, ' a\n-b\n+c')).status).toBe(404);
  });
});
