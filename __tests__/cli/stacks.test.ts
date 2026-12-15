// @vitest-environment node
// Stacked PRs: create/list/show/update/close/restack treating them as one.
import fs from 'fs';
import path from 'path';

import { orderByStack } from '../../cli/commands/pr';
import { captureAnchor } from '../../lib/comment-anchor';
import {
  addComment,
  createPR,
  getComments,
  getLatestDiff,
  getPRByUuid,
  listPRs,
  updatePRStatus,
  type PullRequest,
} from '../../lib/database';
import { AuthorKind, CommentRelocationStatus, LineType, PullRequestStatus } from '../../lib/enum';
import { getParent } from '../../lib/stack';
import { flat, git, makeRepo, runCli, writeFile } from './harness';

/** A PR row with placeholder commits: enough for stack derivation, which
 * only uses branch names and status. */
function addPR(repo: string, baseRef: string, headRef: string): PullRequest {
  const uuid = createPR(repo, headRef, baseRef, headRef, '0'.repeat(40), '1'.repeat(40), 'd');
  return getPRByUuid(uuid)!;
}

describe('orderByStack', () => {
  test('a branch cycle terminates', () => {
    const a = addPR('/r', 'b', 'a');
    const b = addPR('/r', 'a', 'b');

    expect(new Set(orderByStack([a, b]).map(([p]) => p.uuid))).toEqual(new Set([a.uuid, b.uuid]));
  });

  test('nests children under parents in the listing', () => {
    const a = addPR('/r', 'main', 'a');
    const other = addPR('/r', 'main', 'other');
    const b = addPR('/r', 'a', 'b');

    // Newest-first, as `list` gets them: b, other, a.
    const ordered = orderByStack([b, other, a]);
    expect(ordered.map(([p, d]) => [p.uuid, d])).toEqual([
      [other.uuid, 0],
      [a.uuid, 0],
      [b.uuid, 1],
    ]);
  });
});

describe('stack commands', () => {
  let repo: string;

  /** main <- a <- b <- c, each branch adding its own file. */
  beforeEach(() => {
    repo = makeRepo();
    let parent = 'main';
    for (const name of ['a', 'b', 'c']) {
      git(repo, ['checkout', '-q', '-b', name, parent]);
      writeFile(repo, `${name}.txt`, `${name} one\n${name} two\n`);
      git(repo, ['add', `${name}.txt`]);
      git(repo, ['commit', '-q', '-m', `add ${name}`]);
      parent = name;
    }
    git(repo, ['checkout', '-q', 'main']);
  });

  async function create(head: string, ...extra: string[]): Promise<PullRequest> {
    const result = await runCli([
      'create',
      '-t',
      `PR ${head}`,
      '--head',
      head,
      '--repo',
      repo,
      ...extra,
    ]);
    expect(result.code).toBe(0);
    return listPRs({ repoPath: repo }).find((p) => p.head_ref === head)!;
  }

  async function createStack(): Promise<[PullRequest, PullRequest, PullRequest]> {
    return [await create('a'), await create('b'), await create('c')];
  }

  function amendA(): void {
    git(repo, ['checkout', '-q', 'a']);
    writeFile(repo, 'a.txt', 'a one\na two\na three\n');
    git(repo, ['commit', '-q', '--amend', '-am', 'add a (amended)']);
    git(repo, ['checkout', '-q', 'main']);
  }

  function approve(pr: PullRequest): void {
    updatePRStatus(pr.uuid, PullRequestStatus.Approved);
  }

  function isAncestor(a: string, b: string): boolean {
    try {
      git(repo, ['merge-base', '--is-ancestor', a, b]);
      return true;
    } catch {
      return false;
    }
  }

  function pr(uuid: string): PullRequest {
    return getPRByUuid(uuid)!;
  }

  function branchExists(branch: string): boolean {
    return git(repo, ['branch', '--list', branch]) !== '';
  }

  /** Land a on main the way a GitHub squash merge does: a new commit with
   * a's changes, which b and c don't descend from. */
  function squashMergeA(): void {
    git(repo, ['checkout', '-q', 'main']);
    git(repo, ['checkout', 'a', '--', 'a.txt']);
    git(repo, ['commit', '-q', '-m', 'a (squashed)']);
  }

  test('create stacks on the nearest open PR branch', async () => {
    const [a, b, c] = await createStack();

    expect(a.base_ref).toBe('main');
    expect(b.base_ref).toBe('a');
    expect(c.base_ref).toBe('b');
    // Only c's own change, not a's and b's too.
    const diff = getLatestDiff(c.uuid) ?? '';
    expect(diff).toContain('c.txt');
    expect(diff).not.toContain('a.txt');
    expect(diff).not.toContain('b.txt');
  });

  test('create --base opts out of stacking', async () => {
    await create('a');
    const b = await create('b', '--base', 'main');

    expect(b.base_ref).toBe('main');
  });

  test('create ignores closed PRs', async () => {
    const a = await create('a');
    updatePRStatus(a.uuid, PullRequestStatus.Closed);

    expect((await create('b')).base_ref).toBe('main');
  });

  test('list nests stacked PRs', async () => {
    await createStack();

    const result = await runCli(['list', '--repo', repo]);

    expect(result.code).toBe(0);
    const lines = result.output.split('\n');
    const aLine = lines.findIndex((line) => line.includes('PR a'));
    expect(lines[aLine + 1]).toContain('└─ PR b');
    expect(lines[aLine + 2]).toContain('└─ PR c');
  });

  test('show prints the stack and flags stale PRs', async () => {
    const [, b] = await createStack();
    amendA();

    const result = await runCli(['show', b.uuid]);

    expect(result.code).toBe(0);
    const stackBlock = result.output.split('Stack').slice(1).join('Stack');
    const bLine = stackBlock.split('\n').find((line) => line.includes(`#${b.uuid}`))!;
    expect(bLine).toContain('→');
    expect(bLine).toContain('needs restack');
    const aLine = stackBlock.split('\n').find((line) => line.includes('PR a'))!;
    expect(aLine).not.toContain('needs restack');
  });

  test('update warns about stale children', async () => {
    const [a, b] = await createStack();
    amendA();

    const result = await runCli(['update', a.uuid]);

    expect(result.code).toBe(0);
    expect(result.output).toContain(b.uuid);
    expect(result.output).toContain(`restack ${a.uuid}`);
  });

  test('restack rebases the whole stack top-down', async () => {
    const [a, b, c] = await createStack();
    approve(b);
    approve(c);
    addComment(
      c.uuid,
      'c.txt',
      2,
      'Nice',
      LineType.New,
      2,
      null,
      undefined,
      captureAnchor(repo, c.head_commit, 'c.txt', 2),
      null,
      null,
      undefined,
      null,
      AuthorKind.Agent,
    );
    amendA();

    const result = await runCli(['restack', a.uuid]);

    expect(result.code).toBe(0);
    expect(isAncestor('a', 'b')).toBe(true);
    expect(isAncestor('b', 'c')).toBe(true);
    // The pre-amend a commit wasn't replayed alongside b's own.
    expect(git(repo, ['rev-list', '--count', 'a..b'])).toBe('1');
    expect(git(repo, ['rev-list', '--count', 'b..c'])).toBe('1');
    // Diffs are unchanged, so the approvals stand.
    expect(pr(b.uuid).status).toBe(PullRequestStatus.Approved);
    expect(pr(c.uuid).status).toBe(PullRequestStatus.Approved);
    expect(pr(c.uuid).base_commit).toBe(git(repo, ['rev-parse', 'b']));
    const comments = getComments(c.uuid);
    expect(comments).toHaveLength(1);
    expect(comments[0].status).toBe(CommentRelocationStatus.Active);
    expect(comments[0].line_number).toBe(2);
    // Back where it started.
    expect(git(repo, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('main');
  });

  test('restack with nothing stale changes nothing', async () => {
    const [a] = await createStack();
    const before = git(repo, ['rev-parse', 'b', 'c']);

    const result = await runCli(['restack', a.uuid]);

    expect(result.code).toBe(0);
    expect(result.output).toContain('Nothing to restack');
    expect(git(repo, ['rev-parse', 'b', 'c'])).toBe(before);
  });

  test('a restack conflict aborts and leaves the branch alone', async () => {
    const [a, b] = await createStack();
    // a now also creates b.txt, clashing with b's commit.
    git(repo, ['checkout', '-q', 'a']);
    writeFile(repo, 'b.txt', 'clash\n');
    git(repo, ['add', 'b.txt']);
    git(repo, ['commit', '-q', '--amend', '-m', 'add a and b.txt']);
    git(repo, ['checkout', '-q', 'main']);
    const bBefore = git(repo, ['rev-parse', 'b']);

    const result = await runCli(['restack', a.uuid]);

    expect(result.code).toBe(1);
    expect(result.output).toContain(b.uuid);
    expect(git(repo, ['rev-parse', 'b'])).toBe(bBefore);
    expect(git(repo, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('main');
    expect(git(repo, ['status', '--porcelain'])).toBe('');
  });

  test('restack refuses a dirty tree', async () => {
    const [a] = await createStack();
    writeFile(repo, 'README.md', 'dirty\n');

    const result = await runCli(['restack', a.uuid]);

    expect(result.code).toBe(1);
    expect(result.output).toContain('uncommitted changes');
  });

  test('close records closed or merged', async () => {
    const a = await create('a');
    let result = await runCli(['close', a.uuid, '--yes']);
    expect(result.code).toBe(0);
    expect(pr(a.uuid).status).toBe(PullRequestStatus.Closed);

    const b = await create('b', '--base', 'main');
    result = await runCli(['close', b.uuid], { answers: ['y'] });
    expect(result.code).toBe(0);
    expect(pr(b.uuid).status).toBe(PullRequestStatus.Closed);

    const c = await create('c', '--base', 'main');
    result = await runCli(['close', c.uuid, '--merged', '--yes']);
    expect(result.code).toBe(0);
    expect(pr(c.uuid).status).toBe(PullRequestStatus.Merged);

    result = await runCli(['close', c.uuid, '--yes']);
    expect(result.output).toContain('already merged');
    expect(pr(c.uuid).status).toBe(PullRequestStatus.Merged);
  });

  test('declining close leaves the PR open', async () => {
    const a = await create('a');
    const result = await runCli(['close', a.uuid, '--merged'], { answers: ['n'] });
    expect(result.code).toBe(0);
    expect(pr(a.uuid).status).toBe(PullRequestStatus.Pending);
  });

  test('close --delete-branch deletes it after moving the stack', async () => {
    const [a, b] = await createStack();
    squashMergeA();

    const result = await runCli(['close', a.uuid, '--merged', '--delete-branch', '--yes']);

    expect(result.code).toBe(0);
    expect(result.output).toContain('Deleted branch a');
    expect(branchExists('a')).toBe(false);
    expect(pr(a.uuid).status).toBe(PullRequestStatus.Merged);
    expect(pr(b.uuid).base_ref).toBe('main');
    expect(isAncestor('main', 'b')).toBe(true);
    expect(isAncestor('b', 'c')).toBe(true);
  });

  test('close --delete-branch keeps commits the PR never included', async () => {
    const a = await create('a');
    git(repo, ['checkout', '-q', 'a']);
    writeFile(repo, 'late.txt', 'late\n');
    git(repo, ['add', 'late.txt']);
    git(repo, ['commit', '-q', '-m', 'after the last update']);
    git(repo, ['checkout', '-q', 'main']);

    let result = await runCli(['close', a.uuid, '--delete-branch', '--yes']);

    expect(result.code).toBe(0);
    expect(result.output).toContain('Kept branch a');
    expect(result.output).toContain('--force');
    expect(branchExists('a')).toBe(true);
    expect(pr(a.uuid).status).toBe(PullRequestStatus.Closed);

    // Already closed: --delete-branch alone retries the cleanup.
    result = await runCli(['close', a.uuid, '--delete-branch', '--force', '--yes']);
    expect(result.code).toBe(0);
    expect(branchExists('a')).toBe(false);
  });

  test('close --delete-branch keeps a checked-out branch', async () => {
    const a = await create('a');
    const b = await create('b', '--base', 'main');
    const worktree = path.join(fs.mkdtempSync(path.join(path.dirname(repo), 'wt-')), 'wt-a');
    git(repo, ['worktree', 'add', '-q', worktree, 'a']);
    git(repo, ['checkout', '-q', 'b']);

    let result = await runCli(['close', a.uuid, '--delete-branch', '--yes']);
    expect(result.code).toBe(0);
    expect(flat(result.output)).toContain('git worktree remove');
    expect(branchExists('a')).toBe(true);

    result = await runCli(['close', b.uuid, '--delete-branch', '--yes']);
    expect(result.code).toBe(0);
    expect(flat(result.output)).toContain('check out another branch there');
    expect(branchExists('b')).toBe(true);

    // Retrying on the already-closed PR reports the failure.
    result = await runCli(['close', b.uuid, '--delete-branch', '--yes']);
    expect(result.code).toBe(1);
    expect(result.output).toContain('already closed');
  });

  test('close --merged rebases the stack onto the base', async () => {
    const [a, b, c] = await createStack();
    approve(b);
    approve(c);
    squashMergeA();

    const result = await runCli(['close', a.uuid, '--merged', '--yes']);

    expect(result.code).toBe(0);
    expect(pr(a.uuid).status).toBe(PullRequestStatus.Merged);
    const retargeted = pr(b.uuid);
    expect(retargeted.base_ref).toBe('main');
    // b now sits on main with only its own commit; a's original commit was
    // left out rather than replayed on top of its squashed copy.
    expect(isAncestor('main', 'b')).toBe(true);
    expect(git(repo, ['rev-list', '--count', 'main..b'])).toBe('1');
    // c was restacked onto the rebased b.
    expect(pr(c.uuid).base_ref).toBe('b');
    expect(isAncestor('b', 'c')).toBe(true);
    expect(git(repo, ['rev-list', '--count', 'b..c'])).toBe('1');
    // Their diffs are unchanged, so the approvals stand.
    expect(retargeted.status).toBe(PullRequestStatus.Approved);
    expect(pr(c.uuid).status).toBe(PullRequestStatus.Approved);
    expect(getParent(retargeted)).toBeNull();
    expect(git(repo, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('main');
  });

  test('close --merged keeps an approval when main also changed a file the child edits', async () => {
    const lines = (edit: Record<number, string> = {}) =>
      Array.from({ length: 20 }, (_, i) => edit[i + 1] ?? `line ${i + 1}`).join('\n') + '\n';
    git(repo, ['checkout', '-q', 'main']);
    writeFile(repo, 'shared.txt', lines());
    git(repo, ['add', 'shared.txt']);
    git(repo, ['commit', '-q', '-m', 'add shared']);
    git(repo, ['rebase', '-q', '--update-refs', 'main', 'c']);
    git(repo, ['checkout', '-q', 'b']);
    writeFile(repo, 'shared.txt', lines({ 15: 'b changed this' }));
    git(repo, ['commit', '-q', '-am', 'b edits shared']);
    git(repo, ['checkout', '-q', 'c']);
    git(repo, ['rebase', '-q', 'b']);
    git(repo, ['checkout', '-q', 'main']);

    const [a, b] = await createStack();
    approve(b);
    const before = getLatestDiff(b.uuid);
    squashMergeA();
    writeFile(repo, 'shared.txt', lines({ 1: 'main changed this' }));
    git(repo, ['commit', '-q', '-am', 'main edits shared']);

    const result = await runCli(['close', a.uuid, '--merged', '--yes']);

    expect(result.code).toBe(0);
    // The diff text changed (blob hashes and line numbers), its changes didn't.
    expect(getLatestDiff(b.uuid)).not.toBe(before);
    expect(pr(b.uuid).status).toBe(PullRequestStatus.Approved);
  });

  test('close --merged mid-stack moves children onto its parent', async () => {
    const [a, b, c] = await createStack();
    // b merged into a, squashed.
    git(repo, ['checkout', '-q', 'a']);
    git(repo, ['checkout', 'b', '--', 'b.txt']);
    git(repo, ['commit', '-q', '-m', 'b (squashed)']);
    git(repo, ['checkout', '-q', 'main']);

    const result = await runCli(['close', b.uuid, '--merged', '--yes']);

    expect(result.code).toBe(0);
    const moved = pr(c.uuid);
    expect(moved.base_ref).toBe('a');
    expect(git(repo, ['rev-list', '--count', 'a..c'])).toBe('1');
    expect(getParent(moved)?.uuid).toBe(a.uuid);
  });

  test('close without --merged retargets children keeping their commits', async () => {
    const [a, b] = await createStack();
    approve(b);
    const bTip = git(repo, ['rev-parse', 'b']);

    const result = await runCli(['close', a.uuid, '--yes']);

    expect(result.code).toBe(0);
    expect(pr(a.uuid).status).toBe(PullRequestStatus.Closed);
    const retargeted = pr(b.uuid);
    expect(retargeted.base_ref).toBe('main');
    expect(git(repo, ['rev-parse', 'b'])).toBe(bTip);
    // a's changes are now part of b's diff, so it needs another look.
    expect(getLatestDiff(b.uuid) ?? '').toContain('a.txt');
    expect(retargeted.status).toBe(PullRequestStatus.Pending);
    expect(result.output).toContain('(diff changed - status reset to pending)');
  });

  test('close --merged refuses a dirty tree with stacked PRs', async () => {
    const [a, b] = await createStack();
    writeFile(repo, 'README.md', 'dirty\n');

    const result = await runCli(['close', a.uuid, '--merged', '--yes']);

    expect(result.code).toBe(1);
    expect(result.output).toContain('uncommitted changes');
    expect(pr(a.uuid).status).toBe(PullRequestStatus.Pending);
    expect(pr(b.uuid).base_ref).toBe('a');
  });

  test('a close --merged conflict leaves the PR open', async () => {
    const [a, b] = await createStack();
    // main gained its own b.txt, clashing with b's commit.
    writeFile(repo, 'b.txt', 'clash\n');
    git(repo, ['add', 'b.txt']);
    git(repo, ['commit', '-q', '-m', 'clash']);
    const bBefore = git(repo, ['rev-parse', 'b']);

    const result = await runCli(['close', a.uuid, '--merged', '--yes']);

    expect(result.code).toBe(1);
    expect(result.output).toContain(`update ${b.uuid} --base main`);
    expect(result.output).toContain(`close ${a.uuid} --merged`);
    expect(pr(a.uuid).status).toBe(PullRequestStatus.Pending);
    expect(pr(b.uuid).base_ref).toBe('a');
    expect(git(repo, ['rev-parse', 'b'])).toBe(bBefore);
    expect(git(repo, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('main');
    expect(git(repo, ['status', '--porcelain'])).toBe('');
  });
});
