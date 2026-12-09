// @vitest-environment node
import {
  classify,
  type MirrorItem,
  PayloadError,
  parsePayload,
  plan,
  type Skipped,
} from '../../cli/github-mirror';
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

function asItem(result: MirrorItem | Skipped): MirrorItem {
  expect(result).toHaveProperty('kind');
  return result as MirrorItem;
}

function isSkipped(result: MirrorItem | Skipped): boolean {
  return !('kind' in result);
}

describe('parsePayload', () => {
  test('reads concatenated pages and objects', () => {
    const text = '[{"id": 1}, {"id": 2}]\n[{"id": 3}]  {"id": 4}\n';
    expect(parsePayload(text).map((o) => o.id)).toEqual([1, 2, 3, 4]);
  });

  test('returns nothing for whitespace', () => {
    expect(parsePayload('  \n')).toEqual([]);
  });

  test('rejects values that are not objects', () => {
    expect(() => parsePayload('[1, 2]')).toThrow(PayloadError);
    expect(() => parsePayload('[1, 2]')).toThrow('Expected JSON objects, got int');
  });

  test('rejects invalid JSON', () => {
    expect(() => parsePayload('{"id": 1')).toThrow(PayloadError);
  });

  test('reads strings containing brackets and quotes', () => {
    const text = '{"id": 1, "body": "a ] } \\" ["}{"id": 2}';
    expect(parsePayload(text).map((o) => o.body ?? o.id)).toEqual(['a ] } " [', 2]);
  });
});

describe('classify', () => {
  test('a line comment', () => {
    const item = asItem(classify(reviewComment(1, { start_line: 1, line: 3, side: 'LEFT' })));
    expect([item.kind, item.path, item.startLine, item.endLine]).toEqual(['line', 'app.py', 1, 3]);
    expect(item.lineType).toBe('old');
    expect(item.author).toBe('github:octocat');
    expect(item.authorKind).toBe('human');
    expect(item.outdated).toBe(false);
  });

  test('an outdated comment falls back to original_line', () => {
    const item = asItem(classify(reviewComment(1, { line: null, original_line: 5 })));
    expect(item.outdated).toBe(true);
    expect(item.endLine).toBe(5);
  });

  test('a bot is an agent', () => {
    const item = asItem(classify(reviewComment(1, { user: user('copilot[bot]', 'Bot') })));
    expect([item.author, item.authorKind]).toEqual(['github:copilot[bot]', 'agent']);
  });

  test('a deleted user is ghost', () => {
    const item = asItem(classify(issueComment(1, { user: null })));
    expect(item.author).toBe('github:ghost');
  });

  test('a reply', () => {
    const item = asItem(classify(reviewComment(2, { in_reply_to_id: 1 })));
    expect([item.kind, item.inReplyTo]).toEqual(['reply', 1]);
  });

  test('a file-level comment is skipped', () => {
    expect(isSkipped(classify(reviewComment(1, { subject_type: 'file', line: null })))).toBe(true);
  });

  test.each([
    ['APPROVED', '', 'approve'],
    ['CHANGES_REQUESTED', 'fix it', 'request_changes'],
    ['COMMENTED', 'thoughts', 'comment'],
  ])('a %s review', (state, body, action) => {
    const item = asItem(classify(review(1, state, body)));
    expect([item.kind, item.reviewAction]).toEqual(['pr', action]);
  });

  test.each(['PENDING', 'DISMISSED'])('a %s review is skipped', (state) => {
    expect(isSkipped(classify(review(1, state, 'x')))).toBe(true);
  });

  test('an empty COMMENTED review is skipped', () => {
    expect(isSkipped(classify(review(1, 'COMMENTED', '')))).toBe(true);
  });

  test('an issue comment', () => {
    const item = asItem(classify(issueComment(1)));
    expect([item.kind, item.reviewAction]).toEqual(['pr', 'comment']);
  });

  test('a missing id is a PayloadError', () => {
    const { id: _id, ...noId } = issueComment(1);
    expect(() => classify(noId)).toThrow("'id'");
  });

  test('plan orders oldest first and dedupes', () => {
    const [items] = plan([
      reviewComment(2, { in_reply_to_id: 1 }),
      reviewComment(1),
      reviewComment(1),
    ]);
    expect(items.map((i) => i.sourceId)).toEqual([1, 2]);
  });
});
