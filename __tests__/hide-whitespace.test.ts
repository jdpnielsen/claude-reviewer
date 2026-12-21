/**
 * Tests for the diff without whitespace-only changes (`?w=1` on
 * GET /api/prs/[id]): the diff and file list it serves, and reviewed changes,
 * which are kept on the full diff and shown on both.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const testDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-reviewer-whitespace-test-'));
process.env.DATABASE_DIR = testDbDir;
process.env.DATABASE_PATH = path.join(testDbDir, 'test.db');

import {
  DELETE as unmarkChangeRoute,
  POST as markChangeRoute,
} from '../app/api/prs/[id]/reviewed/change/route';
import { GET as prGetRoute } from '../app/api/prs/[id]/route';
import { buildDiffRows, commentsOffRows } from '../app/prs/[id]/diff-rows';
import type { CommentWithReplies } from '../app/prs/[id]/types';
import { closeDatabase, createPR } from '../lib/database';
import { splitDiffFiles, withoutWhitespaceChanges } from '../lib/diff';
import { diffChanges, overlappingChanges } from '../lib/diff-changes';
import { LineType } from '../lib/enum';
import { getRefDiff } from '../lib/git';

afterAll(() => {
  closeDatabase();
  fs.rmSync(testDbDir, { recursive: true, force: true });
});

// A table as a formatter pads it, before and after one cell is widened.
const TABLE_BEFORE = [
  '| Key | Action  |',
  '| --- | ------- |',
  '| `j` | Next    |',
  '| `a` | Approve |',
  '| `d` | Deny    |',
];
const TABLE_AFTER = [
  '| Key | Action                |',
  '| --- | --------------------- |',
  '| `j` | Next                  |',
  '| `a` | Approve and go to next |',
  '| `d` | Deny                  |',
];

describe('overlappingChanges', () => {
  test('maps each change to the changes of the full diff on the same lines', () => {
    const full = ['@@ -1,5 +1,5 @@', '-a', '-b', '-c', '+a ', '+B', '+c ', ' d', '-e', '+e '];
    const shown = ['@@ -1,4 +1,4 @@', ' a', '-b', '+B', ' c', ' d'];
    expect(overlappingChanges(full, shown)).toEqual([[0]]);
  });

  test('matches a removal only on removed lines and an addition only on added ones', () => {
    const full = ['@@ -1,3 +1,3 @@', '-a', '+x', ' b', '-c', '+y'];
    // Removes line 3 and adds nothing in its place: overlaps the second
    // change's removal only.
    const shown = ['@@ -2,2 +2,1 @@', ' b', '-c'];
    expect(overlappingChanges(full, shown)).toEqual([[1]]);
  });
});

describe('withoutWhitespaceChanges', () => {
  const section = (file: string, hunk: string[]) =>
    [
      `diff --git a/${file} b/${file}`,
      'index 1..2 100644',
      `--- a/${file}`,
      `+++ b/${file}`,
      ...hunk,
    ].join('\n');

  test("keeps every file of the full diff, in its order, with the other diff's hunks", () => {
    const full = [
      section('a.txt', ['@@ -1 +1 @@', '-a', '+ a']),
      section('b.txt', ['@@ -1,2 +1,2 @@', '-b', '-c', '+ b', '+C']),
    ].join('\n');
    const ignoring = section('b.txt', ['@@ -1,2 +1,2 @@', ' b', '-c', '+C']);

    const result = withoutWhitespaceChanges(full, ignoring);
    expect(result.whitespaceOnlyPaths).toEqual(['a.txt']);
    const sections = splitDiffFiles(result.diff);
    expect(sections.map((s) => s.info.path)).toEqual(['a.txt', 'b.txt']);
    expect(sections[0].hunkLines).toEqual([]);
    expect(sections[1].hunkLines).toEqual(['@@ -1,2 +1,2 @@', ' b', '-c', '+C']);
  });
});

describe('commentsOffRows', () => {
  const thread = (line: number, lineType: LineType): CommentWithReplies =>
    ({
      comment: {
        uuid: `c${line}${lineType}`,
        line_number: line,
        end_line_number: line,
        line_type: lineType,
      },
      replies: [],
    }) as unknown as CommentWithReplies;

  test('lists the comments whose last line no row of the diff shows', () => {
    const rows = buildDiffRows(['@@ -2,2 +2,2 @@', ' b', '-c', '+C']);
    const onContext = thread(2, LineType.New);
    const onRemoved = thread(3, LineType.Old);
    const offDiff = thread(1, LineType.New);
    const oldSideOfContext = thread(2, LineType.Old);
    expect(commentsOffRows(rows, [onContext, onRemoved, offDiff, oldSideOfContext])).toEqual([
      offDiff,
      oldSideOfContext,
    ]);
  });
});

describe('GET /api/prs/[id]?w=1 and reviewed changes', () => {
  let repoDir: string;
  let uuid: string;

  const TABLE = 'table.md';
  const INDENTED = 'indented.txt';

  function runGit(args: string[]): string {
    return execFileSync('git', args, { cwd: repoDir, encoding: 'utf-8', stdio: 'pipe' }).trim();
  }

  function routeParams(id: string) {
    return { params: Promise.resolve({ id }) };
  }

  async function prJson(hideWhitespace: boolean) {
    const res = await prGetRoute(
      new Request(`http://test/api/prs/${uuid}${hideWhitespace ? '?w=1' : ''}`) as never,
      routeParams(uuid),
    );
    expect(res.status).toBe(200);
    return res.json();
  }

  function tableChanges(diff: string) {
    const section = splitDiffFiles(diff).find((s) => s.info.path === TABLE)!;
    return diffChanges(section.hunkLines);
  }

  async function setReviewed(change: string, reviewed: boolean, ignoreWhitespace: boolean) {
    const req = new Request(`http://test/api/prs/${uuid}/reviewed/change`, {
      method: reviewed ? 'POST' : 'DELETE',
      body: JSON.stringify({ filePath: TABLE, commitSha: null, change, ignoreWhitespace }),
    });
    return (reviewed ? markChangeRoute : unmarkChangeRoute)(req as never, routeParams(uuid));
  }

  beforeAll(() => {
    repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-reviewer-whitespace-repo-'));
    runGit(['init']);
    runGit(['config', 'user.email', 'test@example.com']);
    runGit(['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repoDir, TABLE), TABLE_BEFORE.join('\n') + '\n');
    fs.writeFileSync(path.join(repoDir, INDENTED), 'a\nb\n');
    runGit(['add', '.']);
    runGit(['commit', '-m', 'base']);
    runGit(['branch', '-M', 'main']);
    const base = runGit(['rev-parse', 'HEAD']);

    runGit(['checkout', '-b', 'feature']);
    fs.writeFileSync(path.join(repoDir, TABLE), TABLE_AFTER.join('\n') + '\n');
    fs.writeFileSync(path.join(repoDir, INDENTED), '  a\n  b\n');
    runGit(['commit', '-am', 'widen the table']);
    const head = runGit(['rev-parse', 'HEAD']);
    uuid = createPR(
      repoDir,
      'table',
      'main',
      'feature',
      base,
      head,
      getRefDiff(repoDir, base, head),
    );
  });

  afterAll(() => {
    fs.rmSync(repoDir, { recursive: true, force: true });
  });

  test('getRefDiff with ignoreWhitespace leaves out a file with only whitespace changes', () => {
    const diff = getRefDiff(repoDir, 'main', 'feature', { ignoreWhitespace: true });
    expect(splitDiffFiles(diff).map((s) => s.info.path)).toEqual([TABLE]);
  });

  test('serves the diff without whitespace-only lines, listing every file', async () => {
    const full = await prJson(false);
    expect(full.whitespaceHidden).toBe(false);
    expect(tableChanges(full.diff)[0].text.split('\n')).toHaveLength(TABLE_BEFORE.length * 2);

    const json = await prJson(true);
    expect(json.whitespaceHidden).toBe(true);
    expect(json.whitespaceOnlyPaths).toEqual([INDENTED]);
    expect(json.files.map((f: { path: string }) => f.path).sort()).toEqual([INDENTED, TABLE]);
    const section = splitDiffFiles(json.diff).find((s) => s.info.path === TABLE)!;
    expect(section.hunkLines.filter((l) => /^[-+]/.test(l))).toEqual([
      `-${TABLE_BEFORE[1]}`,
      `+${TABLE_AFTER[1]}`,
      `-${TABLE_BEFORE[3]}`,
      `+${TABLE_AFTER[3]}`,
    ]);
    expect(splitDiffFiles(json.diff).find((s) => s.info.path === INDENTED)!.hunkLines).toEqual([]);
  });

  test('a change marked with whitespace hidden is reviewed in both diffs', async () => {
    const shown = tableChanges((await prJson(true)).diff);
    expect(shown).toHaveLength(2);

    expect((await setReviewed(shown[1].text, true, true)).status).toBe(200);
    // The full diff's one change covers both of the shown ones.
    expect((await prJson(false)).reviewedChanges).toEqual({ [TABLE]: [0] });
    expect((await prJson(true)).reviewedChanges).toEqual({ [TABLE]: [0, 1] });

    expect((await setReviewed(shown[0].text, false, true)).status).toBe(200);
    expect((await prJson(false)).reviewedChanges).toEqual({});
    expect((await prJson(true)).reviewedChanges).toEqual({});
  });

  test('a change marked in the full diff is reviewed with whitespace hidden', async () => {
    const [change] = tableChanges((await prJson(false)).diff);
    expect((await setReviewed(change.text, true, false)).status).toBe(200);
    expect((await prJson(true)).reviewedChanges).toEqual({ [TABLE]: [0, 1] });
    await setReviewed(change.text, false, false);
  });

  test('a change that is not in the diff without whitespace is not marked', async () => {
    const [change] = tableChanges((await prJson(false)).diff);
    expect((await setReviewed(change.text, true, true)).status).toBe(404);
  });
});
