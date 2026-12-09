// @vitest-environment node
import { createPR, getAuthorByName, getComments, getReplies } from '../../lib/database';
import { commitAll, git, makeRepo, runCli, writeFile } from './harness';

const URL = 'https://github.com/o/r/pull/7';

type Obj = Record<string, unknown>;

function user(login = 'octocat', type = 'User'): Obj {
  return { login, type };
}

const pad = (n: number) => String(n).padStart(2, '0');

function reviewComment(id: number, overrides: Obj = {}): Obj {
  return {
    id,
    html_url: `${URL}#discussion_r${id}`,
    diff_hunk: '@@ -1,3 +1,3 @@',
    path: 'app.py',
    line: 2,
    start_line: null,
    side: 'RIGHT',
    original_line: 2,
    original_start_line: null,
    user: user(),
    body: `comment ${id}`,
    created_at: `2026-12-01T00:00:${pad(id)}Z`,
    ...overrides,
  };
}

function review(id: number, state: string, body = ''): Obj {
  return {
    id,
    html_url: `${URL}#pullrequestreview-${id}`,
    state,
    submitted_at: `2026-12-01T00:01:${pad(id)}Z`,
    user: user('reviewer'),
    body,
  };
}

function issueComment(id: number, overrides: Obj = {}): Obj {
  return {
    id,
    html_url: `${URL}#issuecomment-${id}`,
    issue_url: 'https://api.github.com/repos/o/r/issues/7',
    user: user(),
    body: `issue comment ${id}`,
    created_at: `2026-12-01T00:02:${pad(id)}Z`,
    ...overrides,
  };
}

/** A PR whose feature branch changes line 2 of app.py to "TWO". */
function makePR(): string {
  const repo = makeRepo();
  writeFile(repo, 'app.py', 'one\ntwo\nthree\n');
  commitAll(repo, 'base');
  git(repo, ['checkout', '-q', '-b', 'feature']);
  writeFile(repo, 'app.py', 'one\nTWO\nthree\n');
  commitAll(repo, 'shout');
  return createPR(
    repo,
    'PR',
    'main',
    'feature',
    git(repo, ['rev-parse', 'main']),
    git(repo, ['rev-parse', 'feature']),
    'd',
  );
}

async function mirror(prUuid: string, ...payloads: Obj[][]): Promise<Record<string, any>> {
  const stdin = payloads.map((p) => JSON.stringify(p)).join('\n');
  const result = await runCli(['mirror', prUuid, '-f', 'json'], { stdin });
  expect(result).toMatchObject({ code: 0 });
  return JSON.parse(result.output);
}

describe('mirror', () => {
  test('mirrors threads, reviews and conversation comments', async () => {
    const prUuid = makePR();

    const out = await mirror(
      prUuid,
      [reviewComment(1), reviewComment(2, { in_reply_to_id: 1, user: user('me2') })],
      [review(3, 'CHANGES_REQUESTED', 'needs work')],
      [issueComment(4)],
    );

    expect(out.added).toHaveLength(4);
    const comments = getComments(prUuid);
    const line = comments.find((c) => c.target_type === 'line')!;
    expect([line.file_path, line.line_number, line.anchor_content]).toEqual(['app.py', 2, 'TWO']);
    expect(line.author).toBe('github:octocat');
    expect(line.author_kind).toBe('human');
    expect(line.source_url).toBe(`${URL}#discussion_r1`);
    expect(line.status).toBe('active');

    const replies = getReplies(line.uuid);
    expect(replies).toHaveLength(1);
    expect([replies[0].author, replies[0].source_url]).toEqual([
      'github:me2',
      `${URL}#discussion_r2`,
    ]);

    const prLevel = comments.filter((c) => c.target_type === 'review_summary');
    expect(prLevel.map((c) => c.review_action ?? '').sort()).toEqual([
      'comment',
      'request_changes',
    ]);
  });

  test('a re-run only adds new comments', async () => {
    const prUuid = makePR();
    await mirror(prUuid, [reviewComment(1)]);

    const out = await mirror(prUuid, [reviewComment(1), reviewComment(2, { in_reply_to_id: 1 })]);

    expect(out.already_mirrored).toBe(1);
    expect(out.added.map((a: { type: string }) => a.type)).toEqual(['reply']);
    const comments = getComments(prUuid);
    expect(comments).toHaveLength(1);
    expect(getReplies(comments[0].uuid)).toHaveLength(1);
  });

  test('a line comment that cannot be placed is orphaned', async () => {
    const prUuid = makePR();

    await mirror(prUuid, [
      reviewComment(1, { line: null, original_line: 2 }),
      reviewComment(2, { path: 'gone.py' }),
    ]);

    const comments = getComments(prUuid);
    expect(comments).toHaveLength(2);
    expect(comments.every((c) => c.status === 'orphaned')).toBe(true);
  });

  test('a reply without its thread is skipped', async () => {
    const prUuid = makePR();

    const out = await mirror(prUuid, [reviewComment(2, { in_reply_to_id: 1 })]);

    expect(out.added).toEqual([]);
    expect(out.skipped[0].reason).toContain('first comment');
  });

  test('--dry-run writes nothing', async () => {
    const prUuid = makePR();

    const result = await runCli(['mirror', prUuid, '--dry-run'], {
      stdin: JSON.stringify([reviewComment(1)]),
    });

    expect(result).toMatchObject({ code: 0 });
    expect(result.output).toContain('Would mirror 1');
    expect(getComments(prUuid)).toEqual([]);
    expect(getAuthorByName('github:octocat')).toBeFalsy();
  });

  test('text output lists what was added and skipped', async () => {
    const prUuid = makePR();

    const result = await runCli(['mirror', prUuid], {
      stdin: JSON.stringify([
        reviewComment(1, { user: user('copilot[bot]', 'Bot') }),
        reviewComment(2, { path: 'gone.py' }),
        review(3, 'PENDING', 'draft'),
      ]),
    });

    expect(result).toMatchObject({ code: 0 });
    expect(result.output).toBe(
      'Mirrored 2 comment(s), 0 already mirrored, 1 skipped\n' +
        '  app.py:2 · github:copilot[bot]\n' +
        '  gone.py:2 [orphaned] · github:octocat\n' +
        `  skipped ${URL}#pullrequestreview-3: review state PENDING\n`,
    );
    expect(getAuthorByName('github:copilot[bot]')?.kind).toBe('agent');
  });

  test('reads the payload from a file', async () => {
    const prUuid = makePR();
    const dir = makeRepo();
    writeFile(dir, 'payload.json', JSON.stringify([issueComment(1)]));

    const result = await runCli(['mirror', prUuid, 'payload.json', '-f', 'json'], { cwd: dir });

    expect(result).toMatchObject({ code: 0 });
    expect(JSON.parse(result.output).added).toHaveLength(1);
  });

  test('a missing file is a usage error', async () => {
    const prUuid = makePR();
    const result = await runCli(['mirror', prUuid, 'nope.json']);
    expect(result.code).toBe(2);
  });

  test('invalid JSON exits 1', async () => {
    const prUuid = makePR();
    const result = await runCli(['mirror', prUuid], { stdin: '[1]' });
    expect(result.code).toBe(1);
    expect(result.output).toContain(
      "Error: Couldn't read GitHub JSON: Expected JSON objects, got int",
    );
  });

  test('an unknown PR exits 1', async () => {
    const result = await runCli(['mirror', 'nope'], { stdin: '[]' });
    expect(result.code).toBe(1);
    expect(result.output).toContain("Error: PR 'nope' not found");
  });

  test('comments shows the GitHub author and link', async () => {
    const prUuid = makePR();
    await mirror(prUuid, [reviewComment(1)]);

    const text = (await runCli(['comments', prUuid])).output;
    const asJson = JSON.parse((await runCli(['comments', prUuid, '-f', 'json'])).output);

    expect(text).toContain('by github:octocat');
    expect(text).toContain(`${URL}#discussion_r1`);
    expect(asJson.comments[0].source_url).toBe(`${URL}#discussion_r1`);
  });
});
