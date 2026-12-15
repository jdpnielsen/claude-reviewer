import { relocateComments } from '../../lib/comment-relocation';
// @vitest-environment node
import {
  addComment,
  addReply,
  createPR,
  ensureAuthor,
  getCommentByUuid,
  getComments,
  getPRByUuid,
  getReplyByUuid,
  getReviews,
  resolveAuthorId,
  resolveComment,
  submitReview,
  updatePRDiff,
  updatePRStatus,
} from '../../lib/database';
import {
  AuthorKind,
  CommentRelocationStatus,
  CommentResolutionMode,
  CommentTargetType,
  LineType,
  PullRequestStatus,
  ReviewAction,
} from '../../lib/enum';
import { commitAll, git, makeRepo, runCli, writeFile } from './harness';

const GH = 'https://github.com/o/r/pull/7#discussion_r1';

/** addComment with only the arguments these tests vary. */
function seedComment(
  prUuid: string,
  options: {
    author?: string;
    sourceUrl?: string;
    content?: string;
    file?: string;
    line?: number;
    commitSha?: string | null;
  } = {},
): string {
  const line = options.line ?? 1;
  return addComment(
    prUuid,
    options.file ?? 'app.py',
    line,
    options.content ?? 'original',
    LineType.New,
    line,
    options.commitSha ?? null,
    CommentTargetType.Line,
    null,
    null,
    null,
    CommentResolutionMode.Fix,
    null,
    AuthorKind.Human,
    { authorId: resolveAuthorId(options.author ?? 'claude'), sourceUrl: options.sourceUrl },
  );
}

function seedReply(commentUuid: string, content: string, author: string): string {
  return addReply(commentUuid, content, { authorId: resolveAuthorId(author) });
}

function nowherePR(): string {
  return createPR('/nowhere', 't', 'main', 'feature', 'a'.repeat(40), 'b'.repeat(40), '');
}

describe('edit', () => {
  test("edits an agent's reply and marks it edited", async () => {
    const pr = nowherePR();
    const reply = seedReply(seedComment(pr, { author: 'me' }), 'fixed in abc', 'claude');

    const result = await runCli(['edit', pr, reply, 'fixed in def']);

    expect(result).toMatchObject({ code: 0 });
    const edited = getReplyByUuid(reply);
    expect(edited?.content).toBe('fixed in def');
    expect(edited?.edited_at).not.toBeNull();
  });

  test("edits an agent's comment", async () => {
    const pr = nowherePR();
    const comment = seedComment(pr);

    expect((await runCli(['edit', pr, comment, 'better wording'])).code).toBe(0);

    const updated = getCommentByUuid(comment);
    expect([updated?.content, updated?.edited_at != null]).toEqual(['better wording', true]);
  });

  test("refuses the reviewer's text without --force", async () => {
    const pr = nowherePR();
    const comment = seedComment(pr, { author: 'me' });
    const reply = seedReply(comment, 'my reply', 'me');

    for (const target of [comment, reply]) {
      const result = await runCli(['edit', pr, target, 'rewritten']);
      expect(result.code).toBe(1);
      expect(result.output).toContain('not an agent');
    }

    expect((await runCli(['edit', pr, reply, 'rewritten', '--force'])).code).toBe(0);
    expect(getReplyByUuid(reply)?.content).toBe('rewritten');
  });

  test('refuses mirrored text even with --force', async () => {
    const pr = nowherePR();
    ensureAuthor(AuthorKind.Agent, 'github:copilot[bot]');
    const comment = seedComment(pr, { author: 'github:copilot[bot]', sourceUrl: GH });

    const result = await runCli(['edit', pr, comment, 'rewritten', '--force']);

    expect(result.code).toBe(1);
    expect(result.output).toContain('mirrored from GitHub');
    expect(getCommentByUuid(comment)?.content).toBe('original');
  });

  test('refuses an item on another PR', async () => {
    const pr = nowherePR();
    const other = createPR('/nowhere', 'u', 'main', 'other', 'c'.repeat(40), 'd'.repeat(40), '');
    const comment = seedComment(other);

    const result = await runCli(['edit', pr, comment, 'rewritten']);

    expect(result.code).toBe(1);
    expect(result.output).toContain('No comment or reply');
  });

  test('refuses empty text', async () => {
    const pr = nowherePR();
    expect((await runCli(['edit', pr, seedComment(pr), '  '])).code).toBe(1);
  });
});

describe('retract', () => {
  test("retracts an agent's reply", async () => {
    const pr = nowherePR();
    const comment = seedComment(pr, { author: 'me' });
    const reply = seedReply(comment, 'oops, wrong thread', 'claude');

    expect((await runCli(['retract', pr, reply])).code).toBe(0);

    expect(getReplyByUuid(reply)).toBeNull();
    expect(getCommentByUuid(comment)).not.toBeNull();
  });

  test("retracts an agent's comment with only agent replies", async () => {
    const pr = nowherePR();
    const comment = seedComment(pr);
    seedReply(comment, 'addendum', 'claude');

    expect((await runCli(['retract', pr, comment])).code).toBe(0);

    expect(getCommentByUuid(comment)).toBeNull();
  });

  test('refuses a thread the reviewer replied to', async () => {
    const pr = nowherePR();
    const comment = seedComment(pr);
    seedReply(comment, 'disagree', 'me');

    const result = await runCli(['retract', pr, comment]);

    expect(result.code).toBe(1);
    expect(result.output).toContain('would delete');
    expect(getCommentByUuid(comment)).not.toBeNull();
    expect((await runCli(['retract', pr, comment, '--force'])).code).toBe(0);
    expect(getCommentByUuid(comment)).toBeNull();
  });

  test("refuses the reviewer's comment without --force", async () => {
    const pr = nowherePR();
    const comment = seedComment(pr, { author: 'me' });

    expect((await runCli(['retract', pr, comment])).code).toBe(1);
    expect(getCommentByUuid(comment)).not.toBeNull();
  });
});

describe('resolve', () => {
  test('resolves and reopens', async () => {
    const pr = nowherePR();
    const comment = seedComment(pr, { author: 'me' });

    expect((await runCli(['resolve', pr, comment])).code).toBe(0);
    expect(Boolean(getCommentByUuid(comment)?.resolved)).toBe(true);

    expect((await runCli(['resolve', pr, comment, '--reopen'])).code).toBe(0);
    expect(Boolean(getCommentByUuid(comment)?.resolved)).toBe(false);
  });

  test('refuses a reply', async () => {
    const pr = nowherePR();
    const reply = seedReply(seedComment(pr), 'r', 'claude');

    const result = await runCli(['resolve', pr, reply]);

    expect(result.code).toBe(1);
    expect(result.output).toContain('is a reply');
  });
});

describe('approve', () => {
  test('approves the PR with a review summary by the agent', async () => {
    const pr = nowherePR();

    const result = await runCli(['approve', pr, 'Checked the rebase: same changes']);

    expect(result.code).toBe(0);
    expect(getPRByUuid(pr)?.status).toBe(PullRequestStatus.Approved);
    expect(getReviews(pr).map((r) => [r.action, r.summary])).toEqual([
      [ReviewAction.Approve, 'Checked the rebase: same changes'],
    ]);
    const [summary] = getComments(pr);
    expect(summary).toMatchObject({
      target_type: CommentTargetType.ReviewSummary,
      review_action: ReviewAction.Approve,
      content: 'Checked the rebase: same changes',
      author_kind: AuthorKind.Agent,
    });
  });

  test('refuses an empty message', async () => {
    const pr = nowherePR();

    const result = await runCli(['approve', pr, '  ']);

    expect(result.code).toBe(1);
    expect(getPRByUuid(pr)?.status).toBe(PullRequestStatus.Pending);
  });

  test('refuses an unknown author without approving', async () => {
    const pr = nowherePR();

    const result = await runCli(['approve', pr, 'ok', '-a', 'nobody']);

    expect(result.code).toBe(1);
    expect(getPRByUuid(pr)?.status).toBe(PullRequestStatus.Pending);
    expect(getReviews(pr)).toEqual([]);
  });

  test('refuses a closed PR', async () => {
    const pr = nowherePR();
    await runCli(['close', pr, '-y']);

    const result = await runCli(['approve', pr, 'ok']);

    expect(result.code).toBe(1);
    expect(result.output).toContain('already closed');
  });
});

function fileDiff(path: string, added: string): string {
  return [
    `diff --git a/${path} b/${path}`,
    'index 1111111..2222222 100644',
    `--- a/${path}`,
    `+++ b/${path}`,
    '@@ -1 +1,2 @@',
    ' context',
    `+${added}`,
    '',
  ].join('\n');
}

describe('since-approval', () => {
  /** A PR a human approved on a.txt and b.txt, then updated to `diff`. */
  function approvedThenUpdated(diff: string): string {
    const approved = fileDiff('a.txt', 'one') + fileDiff('b.txt', 'two');
    const pr = createPR(
      '/nowhere',
      't',
      'main',
      'feature',
      'a'.repeat(40),
      'b'.repeat(40),
      approved,
    );
    submitReview(pr, ReviewAction.Approve, 'Looks good');
    updatePRDiff(pr, diff, 'c'.repeat(40), 'd'.repeat(40));
    updatePRStatus(pr, PullRequestStatus.Pending);
    return pr;
  }

  test('lists the files whose changes are the same and the ones that differ', async () => {
    const pr = approvedThenUpdated(
      fileDiff('a.txt', 'one') + fileDiff('b.txt', 'two, changed') + fileDiff('c.txt', 'new'),
    );

    const result = await runCli(['since-approval', pr, '-f', 'json']);

    expect(result.code).toBe(0);
    const comparison = JSON.parse(result.output);
    expect(comparison).toMatchObject({
      summary: 'Looks good',
      approvedRevision: 1,
      currentRevision: 2,
      same: ['a.txt'],
      removed: [],
    });
    expect(comparison.changed.map((f: { path: string }) => f.path)).toEqual(['b.txt']);
    expect(comparison.changed[0].approved).toContain('+two');
    expect(comparison.changed[0].current).toContain('+two, changed');
    expect(comparison.added.map((f: { path: string }) => f.path)).toEqual(['c.txt']);
  });

  test('reports when every file has the same changes', async () => {
    const pr = approvedThenUpdated(fileDiff('a.txt', 'one') + fileDiff('b.txt', 'two'));

    const result = await runCli(['since-approval', pr]);

    expect(result.code).toBe(0);
    expect(result.output).toContain('Every file has the same changes as when it was approved');
  });

  test('lists a file the PR no longer changes', async () => {
    const pr = approvedThenUpdated(fileDiff('a.txt', 'one'));

    const result = await runCli(['since-approval', pr]);

    expect(result.output).toContain('No longer changed:');
    expect(result.output).toContain('b.txt');
  });

  test('refuses a PR whose latest review requested changes', async () => {
    const pr = approvedThenUpdated(fileDiff('a.txt', 'one'));
    submitReview(pr, ReviewAction.RequestChanges, 'Not yet');

    const result = await runCli(['since-approval', pr]);

    expect(result.code).toBe(1);
    expect(result.output).toContain('requested changes');
  });

  test('refuses a PR that was never approved', async () => {
    const result = await runCli(['since-approval', nowherePR()]);

    expect(result.code).toBe(1);
    expect(result.output).toContain('never been approved');
  });
});

test('comments lists reply ids and edits', async () => {
  const pr = nowherePR();
  const comment = seedComment(pr, { author: 'me' });
  const reply = seedReply(comment, 'first take', 'claude');
  await runCli(['edit', pr, reply, 'second take']);

  const { output } = await runCli(['comments', pr]);

  expect(output).toContain(reply);
  expect(output).toContain('edited');
  expect(output).toContain('second take');
});

describe('reply', () => {
  test('an unknown author errors clearly', async () => {
    const pr = createPR('/repo', 'PR', 'main', 'f', 'a', 'b', 'd');
    const comment = seedComment(pr, { author: 'me' });

    const result = await runCli(['reply', pr, comment, 'a reply', '--author', 'Nobody']);

    expect(result.code).toBe(1);
    expect(result.output).toContain('Unknown author');
  });
});

/** main, plus a feature branch whose commits each change app.py. */
function featureRepo(...versions: [content: string, message: string][]): string {
  const repo = makeRepo();
  writeFile(repo, 'app.py', 'one\ntwo\nthree\n');
  commitAll(repo, 'base commit');
  git(repo, ['checkout', '-q', '-b', 'feature']);
  for (const [content, message] of versions) {
    writeFile(repo, 'app.py', content);
    commitAll(repo, message);
  }
  return repo;
}

function createRepoPR(repo: string): string {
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

describe('comment', () => {
  const repoWithTwoCommits = () =>
    featureRepo(['one\nTWO\nthree\n', 'shout two'], ['one\nTWO\nthree\nfour\n', 'add four']);

  test('a line comment is anchored and written by the agent', async () => {
    const repo = repoWithTwoCommits();
    const pr = createRepoPR(repo);

    const result = await runCli(['comment', pr, 'Why shout?', '-l', 'app.py:2-3']);

    expect(result).toMatchObject({ code: 0 });
    const [c] = getComments(pr);
    expect([c.file_path, c.line_number, c.end_line_number]).toEqual(['app.py', 2, 3]);
    expect(c.line_type).toBe('new');
    expect(c.commit_sha).toBeNull();
    expect(c.anchor_content).toBe('TWO');
    expect(c.anchor_context_before).toBe('one');
    expect(c.author_kind).toBe('agent');
    expect(c.author).toBe('claude');
  });

  test('an old-side comment anchors to the base', async () => {
    const repo = repoWithTwoCommits();
    const pr = createRepoPR(repo);

    const result = await runCli(['comment', pr, 'was fine', '-l', 'app.py:2', '--old']);

    expect(result).toMatchObject({ code: 0 });
    const [c] = getComments(pr);
    expect(c.line_type).toBe('old');
    expect(c.anchor_content).toBe('two');
  });

  test("a commit-scoped comment reads that commit's blob", async () => {
    const repo = repoWithTwoCommits();
    const pr = createRepoPR(repo);
    const first = git(repo, ['rev-parse', 'feature~1']);

    const result = await runCli([
      'comment',
      pr,
      'note',
      '-l',
      'app.py:3',
      '--commit',
      first.slice(0, 7),
    ]);

    expect(result).toMatchObject({ code: 0 });
    const [c] = getComments(pr);
    expect(c.commit_sha).toBe(first);
    expect(c.anchor_context_after).toBe('');
  });

  test('a commit message comment', async () => {
    const repo = repoWithTwoCommits();
    const pr = createRepoPR(repo);

    const result = await runCli([
      'comment',
      pr,
      'say why',
      '--commit-message',
      'feature',
      '--mode',
      'discuss',
    ]);

    expect(result).toMatchObject({ code: 0 });
    const [c] = getComments(pr);
    expect(c.target_type).toBe('commit_message');
    expect(c.commit_sha).toBe(git(repo, ['rev-parse', 'feature']));
    expect(c.resolution_mode).toBe(CommentResolutionMode.Discuss);
  });

  test.each([
    [['-l', 'app.py:9'], 'no line 9'],
    [['-l', 'app.py:2-9'], 'no line 9'],
    [['-l', 'base.txt:1'], "isn't changed"],
    [['-l', 'app.py'], 'FILE:LINE'],
    [['-l', 'app.py:3-2'], 'Invalid line range'],
    [['-l', 'app.py:1', '--commit', 'main'], "not one of this PR's commits"],
    [['--commit-message', 'nope'], "not one of this PR's commits"],
    [[], 'exactly one of'],
    [['-l', 'app.py:1', '--commit-message', 'feature'], 'exactly one of'],
  ])('rejects %j', async (args, error) => {
    const repo = repoWithTwoCommits();
    const pr = createRepoPR(repo);

    const result = await runCli(['comment', pr, 'msg', ...args]);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain(error);
    expect(getComments(pr)).toEqual([]);
  });

  test('an unknown author errors clearly', async () => {
    const repo = repoWithTwoCommits();
    const pr = createRepoPR(repo);

    const result = await runCli(['comment', pr, 'msg', '-l', 'app.py:2', '-a', 'Nobody']);

    expect(result.code).toBe(1);
    expect(result.output).toContain("Error: Unknown author 'Nobody'");
    expect(getComments(pr)).toEqual([]);
  });

  test('comments lists the agent as author', async () => {
    const repo = repoWithTwoCommits();
    const pr = createRepoPR(repo);
    await runCli(['comment', pr, 'Why shout?', '-l', 'app.py:2']);
    seedComment(pr, { author: 'me', content: 'human note' });

    const result = await runCli(['comments', pr, '-f', 'json']);

    const byText = Object.fromEntries(
      JSON.parse(result.output).comments.map((c: { text: string }) => [c.text, c]),
    );
    expect(byText['Why shout?'].author_kind).toBe('agent');
    expect(byText['human note'].author_kind).toBe('human');
  });
});

describe('orphaned threads', () => {
  const shoutRepo = () => featureRepo(['one\nTWO\nthree\n', 'shout two']);

  async function comment(pr: string, text: string, location: string): Promise<string> {
    await runCli(['comment', pr, text, '-l', location]);
    const found = getComments(pr).find((c) => c.content === text);
    if (!found) throw new Error(`no comment '${text}'`);
    return found.uuid;
  }

  /** Amend line two away and move the PR to the new head, relocating its
   * comments as `update` does. */
  function rewriteAwayLineTwo(repo: string, pr: string): void {
    writeFile(repo, 'app.py', 'one\nthree\nfour\n');
    git(repo, ['commit', '-q', '--amend', '-am', 'drop two, add four']);
    const base = git(repo, ['rev-parse', 'main']);
    const head = git(repo, ['rev-parse', 'feature']);
    const { oldBaseCommit, oldHeadCommit } = updatePRDiff(pr, 'd', head, base);
    relocateComments(pr, repo, oldBaseCommit, oldHeadCommit, base, head);
  }

  test('comments tags an orphaned thread', async () => {
    const repo = shoutRepo();
    const pr = createRepoPR(repo);
    await comment(pr, 'Why shout?', 'app.py:2');
    rewriteAwayLineTwo(repo, pr);

    const text = (await runCli(['comments', pr])).output;
    const [asJson] = JSON.parse((await runCli(['comments', pr, '-f', 'json'])).output).comments;

    expect(text).toContain('[orphaned]');
    expect(asJson.status).toBe('orphaned');
  });

  test('comments tags a comment on an autosquash preview commit', async () => {
    const repo = shoutRepo();
    const pr = createRepoPR(repo);
    // A commit no range reaches, as the web UI's preview builds them.
    const tree = git(repo, ['rev-parse', 'HEAD^{tree}']);
    const squashed = git(repo, ['commit-tree', tree, '-p', 'HEAD', '-m', 'squashed']);
    seedComment(pr, { author: 'me', content: 'on the squash', commitSha: squashed });

    const text = (await runCli(['comments', pr])).output;
    const [asJson] = JSON.parse((await runCli(['comments', pr, '-f', 'json'])).output).comments;

    expect(text).toContain(`[${squashed.slice(0, 7)}, autosquash preview]`);
    expect(asJson.in_autosquash_preview).toBe(true);
  });

  test('move re-anchors an orphaned thread', async () => {
    const repo = shoutRepo();
    const pr = createRepoPR(repo);
    const commentUuid = await comment(pr, 'Why shout?', 'app.py:2');
    rewriteAwayLineTwo(repo, pr);
    expect(getCommentByUuid(commentUuid)?.status).toBe(CommentRelocationStatus.Orphaned);

    const result = await runCli(['move', pr, commentUuid, '-l', 'app.py:3']);

    expect(result).toMatchObject({ code: 0 });
    const c = getCommentByUuid(commentUuid);
    expect([c?.file_path, c?.line_number, c?.end_line_number]).toEqual(['app.py', 3, 3]);
    expect(c?.status).toBe(CommentRelocationStatus.Active);
    expect([c?.anchor_content, c?.anchor_context_before]).toEqual(['four', 'one\nthree']);
  });

  test('move re-anchors an orphaned commit-message thread', async () => {
    const repo = shoutRepo();
    const pr = createRepoPR(repo);
    await runCli(['comment', pr, 'reword', '--commit-message', 'feature']);
    const [c] = getComments(pr);
    rewriteAwayLineTwo(repo, pr);
    expect(getCommentByUuid(c.uuid)?.status).toBe(CommentRelocationStatus.Orphaned);

    const result = await runCli(['move', pr, c.uuid, '--commit-message', 'feature']);

    expect(result).toMatchObject({ code: 0 });
    const moved = getCommentByUuid(c.uuid);
    expect(moved?.commit_sha).toBe(git(repo, ['rev-parse', 'feature']));
    expect(moved?.status).toBe(CommentRelocationStatus.Active);
  });

  test('move rejects --line for a commit message comment', async () => {
    const repo = shoutRepo();
    const pr = createRepoPR(repo);
    await runCli(['comment', pr, 'reword', '--commit-message', 'feature']);
    const [c] = getComments(pr);

    const result = await runCli(['move', pr, c.uuid, '-l', 'app.py:2']);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain('move it with --commit-message');
  });

  test('move rejects --commit-message for a line comment', async () => {
    const repo = shoutRepo();
    const pr = createRepoPR(repo);
    const commentUuid = await comment(pr, 'Why shout?', 'app.py:2');

    const result = await runCli(['move', pr, commentUuid, '--commit-message', 'feature']);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain('move it with --line');
  });

  test('move needs exactly one of --line and --commit-message', async () => {
    const repo = shoutRepo();
    const pr = createRepoPR(repo);
    const commentUuid = await comment(pr, 'Why shout?', 'app.py:2');

    const result = await runCli(['move', pr, commentUuid]);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain('exactly one of --line or --commit-message');
  });

  test("move rejects another PR's comment", async () => {
    const repo = shoutRepo();
    const pr = createRepoPR(repo);
    const other = createRepoPR(repo);
    const commentUuid = await comment(other, 'Why shout?', 'app.py:2');

    const result = await runCli(['move', pr, commentUuid, '-l', 'app.py:1']);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain('not found on PR');
  });

  test('move validates the new location', async () => {
    const repo = shoutRepo();
    const pr = createRepoPR(repo);
    const commentUuid = await comment(pr, 'Why shout?', 'app.py:2');

    const result = await runCli(['move', pr, commentUuid, '-l', 'app.py:9']);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain('no line 9');
    expect(getCommentByUuid(commentUuid)?.line_number).toBe(2);
  });

  test('comments --unresolved omits resolved threads', async () => {
    const repo = shoutRepo();
    const pr = createRepoPR(repo);
    await comment(pr, 'Why shout?', 'app.py:2');
    resolveComment(await comment(pr, 'Settled already', 'app.py:2'));
    rewriteAwayLineTwo(repo, pr);

    const unresolved = (await runCli(['comments', pr, '-u'])).output;

    expect(unresolved).toContain('Why shout?');
    expect(unresolved).not.toContain('Settled already');
  });
});

describe('comments --awaiting-agent and --awaiting-human', () => {
  /** A PR with one unresolved thread in each state, and one resolved thread. */
  function seedThreads(): string {
    const pr = nowherePR();
    seedComment(pr, { author: 'me', content: 'Human comment, no reply' });
    seedReply(seedComment(pr, { author: 'me', content: 'Agent replied' }), 'done', 'claude');
    const answered = seedComment(pr, { author: 'me', content: 'Human answered agent' });
    seedReply(answered, 'done', 'claude');
    seedReply(answered, 'not quite', 'me');
    seedComment(pr, { author: 'claude', content: 'Agent comment, no reply' });
    resolveComment(seedComment(pr, { author: 'me', content: 'Resolved human comment' }));
    return pr;
  }

  test('--awaiting-agent lists unresolved threads whose last message is not by an agent', async () => {
    const result = await runCli(['comments', seedThreads(), '--awaiting-agent']);

    expect(result.code).toBe(0);
    expect(result.output).toContain('Human comment, no reply');
    expect(result.output).toContain('Human answered agent');
    expect(result.output).not.toContain('Agent replied');
    expect(result.output).not.toContain('Agent comment, no reply');
    expect(result.output).not.toContain('Resolved human comment');
  });

  test('--awaiting-human lists unresolved threads whose last message is by an agent', async () => {
    const result = await runCli(['comments', seedThreads(), '--awaiting-human', '-f', 'json']);

    const contents = JSON.parse(result.output).comments.map((c: { text: string }) => c.text);
    expect(contents.sort()).toEqual(['Agent comment, no reply', 'Agent replied']);
  });

  test('rejects --awaiting-agent with --awaiting-human', async () => {
    const result = await runCli(['comments', nowherePR(), '--awaiting-agent', '--awaiting-human']);

    expect(result.code).not.toBe(0);
  });
});
