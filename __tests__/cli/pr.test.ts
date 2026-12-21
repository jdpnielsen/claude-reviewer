// @vitest-environment node
// PR lifecycle commands: create, list, close, delete, update and show.
import fs from 'fs';
import path from 'path';

import { captureAnchor } from '../../lib/comment-anchor';
import {
  addComment,
  createPR,
  getComments,
  getLatestDiff,
  getPRByUuid,
  listPRs,
  resolveComment,
  updatePRMetadata,
  updatePRStatus,
  type PullRequest,
} from '../../lib/database';
import { AuthorKind, LineType, PullRequestStatus } from '../../lib/enum';
import { commitAll, flat, git, makeRepo, runCli, writeFile } from './harness';

function pr(uuid: string): PullRequest {
  return getPRByUuid(uuid)!;
}

/** A line comment on the PR's head, as the `comment` command adds it. */
function comment(prUuid: string, text: string, file: string, line: number): string {
  const p = pr(prUuid);
  return addComment(
    prUuid,
    file,
    line,
    text,
    LineType.New,
    line,
    null,
    undefined,
    captureAnchor(p.repo_path, p.head_commit, file, line),
    null,
    null,
    undefined,
    null,
    AuthorKind.Agent,
  );
}

describe('create', () => {
  let repo: string;

  beforeEach(() => {
    repo = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    writeFile(repo, 'feature.txt', 'feature work\n');
    commitAll(repo, 'feature commit');
  });

  test('creates a PR for the current branch against the default branch', async () => {
    const result = await runCli(['create', '-t', 'My PR', '-d', 'Body', '--repo', repo]);

    expect(result.code).toBe(0);
    expect(result.output).toContain('Auto-detected base branch: main');
    expect(result.output).toContain('New PR Created');
    const [created] = listPRs({ repoPath: repo });
    expect(created.title).toBe('My PR');
    expect(created.description).toBe('Body');
    expect(created.base_ref).toBe('main');
    expect(created.head_ref).toBe('feature');
    expect(created.head_commit).toBe(git(repo, ['rev-parse', 'feature']));
    expect(getLatestDiff(created.uuid)).toContain('feature.txt');
    expect(result.output).toContain(`PR #${created.uuid} created successfully`);
  });

  test('-h names the head branch', async () => {
    git(repo, ['checkout', '-q', 'main']);

    const result = await runCli(['create', '-t', 'T', '-h', 'feature', '-b', 'main', '-r', repo]);

    expect(result.code).toBe(0);
    expect(listPRs({ repoPath: repo })[0].head_ref).toBe('feature');
  });

  test('rejects a head equal to the base', async () => {
    const result = await runCli(['create', '-t', 'T', '--base', 'feature', '--repo', repo]);

    expect(result.code).toBe(1);
    expect(result.output).toContain('is the same as base branch');
    expect(listPRs({ repoPath: repo })).toHaveLength(0);
  });

  test('rejects an unknown base', async () => {
    const result = await runCli(['create', '-t', 'T', '--base', 'nope', '--repo', repo]);

    expect(result.code).toBe(1);
    expect(result.output).toContain("Ref 'nope' not found");
  });

  test('rejects a directory that is not a git repository', async () => {
    const dir = fs.mkdtempSync(path.join(path.dirname(repo), 'plain-'));

    const result = await runCli(['create', '-t', 'T', '--repo', dir]);

    expect(result.code).toBe(1);
    expect(result.output).toContain('Not a git repository');
  });

  test('requires a title', async () => {
    const result = await runCli(['create', '--repo', repo]);

    expect(result.code).toBe(2);
  });
});

describe('list', () => {
  test('lists the PRs of the repository it runs in', async () => {
    const repo = makeRepo();
    const other = makeRepo();
    const uuid = createPR(repo, 'Mine', 'main', 'feature', 'a', 'b', 'd');
    createPR(other, 'Not mine', 'main', 'feature', 'a', 'b', 'd');

    const result = await runCli(['list'], { cwd: repo });

    expect(result.code).toBe(0);
    expect(result.output).toContain(`Pull Requests (${path.basename(repo)})`);
    expect(result.output).toContain(uuid);
    expect(result.output).toContain('Mine');
    expect(result.output).not.toContain('Not mine');

    const all = await runCli(['list', '--all'], { cwd: repo });
    expect(all.output).toContain('Not mine');
  });

  test('filters by status', async () => {
    const repo = makeRepo();
    createPR(repo, 'Open one', 'main', 'a', 'a', 'b', 'd');
    const closed = createPR(repo, 'Closed one', 'main', 'b', 'a', 'b', 'd');
    await runCli(['close', closed, '--yes']);

    const result = await runCli(['list', '--repo', repo, '--status', 'closed']);

    expect(result.code).toBe(0);
    expect(result.output).toContain('Closed one');
    expect(result.output).not.toContain('Open one');
  });

  test('rejects an unknown status', async () => {
    const result = await runCli(['list', '--status', 'bogus']);

    expect(result.code).toBe(2);
  });

  test("shows whether each open PR's branch is pushed", async () => {
    const repo = makeRepo();
    const remote = `${repo}-remote.git`;
    git(repo, ['init', '-q', '--bare', remote]);
    git(repo, ['remote', 'add', 'origin', remote]);
    git(repo, ['branch', 'pushed']);
    git(repo, ['branch', 'local']);
    git(repo, ['push', '-q', '-u', 'origin', 'pushed']);
    createPR(repo, 'Pushed one', 'main', 'pushed', 'a', 'b', 'd');
    createPR(repo, 'Local one', 'main', 'local', 'a', 'b', 'd');

    const result = await runCli(['list'], { cwd: repo });

    expect(result.code).toBe(0);
    expect(result.output).toContain('Remote');
    expect(flat(result.output)).toMatch(/Pushed one .*pushed .*pending .*in sync/);
    expect(flat(result.output)).toMatch(/Local one .*local .*pending .*not pushed/);
  });

  test('suggests --all when the repository has no PRs', async () => {
    const repo = makeRepo();

    const result = await runCli(['list'], { cwd: repo });

    expect(result.code).toBe(0);
    expect(result.output).toContain('No PRs found for repository');
    expect(result.output).toContain('--all');
  });
});

describe('close and delete', () => {
  test('close asks first and records the PR as closed', async () => {
    const uuid = createPR(makeRepo(), 'Title', 'main', 'feature', 'a', 'b', 'd');

    const result = await runCli(['close', uuid], { answers: ['y'] });

    expect(result.code).toBe(0);
    expect(result.output).toContain(`close PR #${uuid} 'Title'?`);
    expect(result.output).toContain(`PR #${uuid} closed`);
    expect(pr(uuid).status).toBe(PullRequestStatus.Closed);
  });

  test('close fails, naming --yes, when stdin ends without an answer', async () => {
    const uuid = createPR(makeRepo(), 'Title', 'main', 'feature', 'a', 'b', 'd');

    const result = await runCli(['close', uuid], { answers: [null] });

    expect(result.code).toBe(1);
    expect(result.output).toContain('Pass --yes to run without the question.');
    expect(pr(uuid).status).toBe(PullRequestStatus.Pending);
  });

  test('delete fails, naming --force, when stdin ends without an answer', async () => {
    const uuid = createPR(makeRepo(), 'Title', 'main', 'feature', 'a', 'b', 'd');

    const result = await runCli(['delete', uuid], { answers: [null] });

    expect(result.code).toBe(1);
    expect(result.output).toContain('Pass --force to run without the question.');
    expect(getPRByUuid(uuid)).not.toBeNull();
  });

  test('close --merged records the PR as merged', async () => {
    const uuid = createPR(makeRepo(), 'Title', 'main', 'feature', 'a', 'b', 'd');

    const result = await runCli(['close', uuid, '--merged', '-y']);

    expect(result.code).toBe(0);
    expect(result.output).toContain('closed as merged');
    expect(pr(uuid).status).toBe(PullRequestStatus.Merged);
  });

  test('close of an unknown PR fails', async () => {
    const result = await runCli(['close', 'nope', '-y']);

    expect(result.code).toBe(1);
  });

  test('delete removes the PR after confirmation', async () => {
    const uuid = createPR(makeRepo(), 'Title', 'main', 'feature', 'a', 'b', 'd');

    const result = await runCli(['delete', uuid], { answers: ['y'] });

    expect(result.code).toBe(0);
    expect(result.output).toContain('permanently delete');
    expect(result.output).toContain(`PR #${uuid} deleted`);
    expect(getPRByUuid(uuid)).toBeNull();
  });

  test('declining delete keeps the PR', async () => {
    const uuid = createPR(makeRepo(), 'Title', 'main', 'feature', 'a', 'b', 'd');

    const result = await runCli(['delete', uuid], { answers: ['n'] });

    expect(result.code).toBe(0);
    expect(result.output).toContain('Aborted');
    expect(getPRByUuid(uuid)).not.toBeNull();
  });

  test('delete --force skips the prompt', async () => {
    const uuid = createPR(makeRepo(), 'Title', 'main', 'feature', 'a', 'b', 'd');

    const result = await runCli(['delete', uuid, '-f']);

    expect(result.code).toBe(0);
    expect(getPRByUuid(uuid)).toBeNull();
  });
});

describe('show', () => {
  test('prints the PR, its comment counts and a diff preview', async () => {
    const repo = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'feature']);
    writeFile(repo, 'big.txt', Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n') + '\n');
    commitAll(repo, 'big');
    await runCli(['create', '-t', 'Show me', '-d', 'A description', '--repo', repo]);
    const [created] = listPRs({ repoPath: repo });
    comment(created.uuid, 'First', 'big.txt', 1);
    resolveComment(comment(created.uuid, 'Second', 'big.txt', 2));

    const result = await runCli(['show', created.uuid]);

    expect(result.code).toBe(0);
    expect(result.output).toContain(`PR #${created.uuid}`);
    expect(result.output).toContain('Title: Show me');
    expect(result.output).toContain('Status: pending');
    expect(result.output).toContain('Branch: feature -> main');
    expect(result.output).toContain(
      'Remote: Push status unknown: the repository, the branch or a remote is missing',
    );
    expect(result.output).toContain('A description');
    expect(result.output).toContain('Comments: 2 (1 unresolved)');
    expect(result.output).toContain('diff --git a/big.txt b/big.txt');
    expect(result.output).toContain('... (truncated)');
    expect(result.output).not.toContain('Stack');
  });

  test('fails for an unknown PR', async () => {
    const result = await runCli(['show', 'nope']);

    expect(result.code).toBe(1);
  });
});

describe('update', () => {
  let repo: string;

  /** main, a diverged release branch, and feature off main. */
  beforeEach(() => {
    repo = makeRepo();
    git(repo, ['checkout', '-q', '-b', 'release']);
    writeFile(repo, 'release.txt', 'release only\n');
    commitAll(repo, 'release commit');
    git(repo, ['checkout', '-q', '-b', 'feature', 'main']);
    writeFile(repo, 'feature.txt', 'feature work\n');
    commitAll(repo, 'feature commit');
  });

  function createUpdatePR(): string {
    return createPR(
      repo,
      'Original title',
      'main',
      'feature',
      git(repo, ['rev-parse', 'main']),
      git(repo, ['rev-parse', 'feature']),
      'original diff',
    );
  }

  /** Branch off main with a single distinguishing commit. */
  function addBranch(name: string, file: string): void {
    git(repo, ['checkout', '-q', '-b', name, 'main']);
    writeFile(repo, file, `${name} work\n`);
    commitAll(repo, `${name} commit`);
    git(repo, ['checkout', '-q', 'main']);
  }

  test('--title renames the PR without touching the base', async () => {
    const uuid = createUpdatePR();

    const result = await runCli(['update', uuid, '--title', 'Renamed title']);

    expect(result.code).toBe(0);
    expect(pr(uuid).title).toBe('Renamed title');
    expect(pr(uuid).base_ref).toBe('main');
  });

  test('--description rewrites the body without touching the title', async () => {
    const uuid = createUpdatePR();

    const result = await runCli([
      'update',
      uuid,
      '--description',
      '## Why\n\nBecause of `reasons`.',
    ]);

    expect(result.code).toBe(0);
    expect(pr(uuid).description).toBe('## Why\n\nBecause of `reasons`.');
    expect(pr(uuid).title).toBe('Original title');
  });

  test('omitting --description keeps the existing one', async () => {
    const uuid = createUpdatePR();
    updatePRMetadata(uuid, { description: 'Existing body' });

    const result = await runCli(['update', uuid, '--title', 'Renamed']);

    expect(result.code).toBe(0);
    expect(pr(uuid).description).toBe('Existing body');
  });

  test('an empty --description clears the body', async () => {
    const uuid = createUpdatePR();
    updatePRMetadata(uuid, { description: 'Existing body' });

    const result = await runCli(['update', uuid, '--description', '']);

    expect(result.code).toBe(0);
    expect(pr(uuid).description).toBe('');
  });

  test('--base retargets the PR and re-diffs against it', async () => {
    const uuid = createUpdatePR();

    const result = await runCli(['update', uuid, '--base', 'release']);

    expect(result.code).toBe(0);
    expect(pr(uuid).base_ref).toBe('release');
    expect(pr(uuid).base_commit).toBe(git(repo, ['rev-parse', 'release']));
    // Three-dot diff against the merge base, so the release-only commit
    // doesn't show up as the PR deleting it.
    const diff = getLatestDiff(uuid) ?? '';
    expect(diff).toContain('feature.txt');
    expect(diff).not.toContain('release.txt');
  });

  test('--title and --base can change in one call', async () => {
    const uuid = createUpdatePR();

    const result = await runCli(['update', uuid, '--title', 'Both', '--base', 'release']);

    expect(result.code).toBe(0);
    expect(pr(uuid).title).toBe('Both');
    expect(pr(uuid).base_ref).toBe('release');
  });

  test('an unknown base is rejected without changing the PR', async () => {
    const uuid = createUpdatePR();

    const result = await runCli(['update', uuid, '--base', 'no-such-branch']);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain('not found');
    expect(pr(uuid).base_ref).toBe('main');
    expect(getLatestDiff(uuid)).toBe('original diff');
  });

  test('a base equal to the head is rejected', async () => {
    const uuid = createUpdatePR();

    const result = await runCli(['update', uuid, '--base', 'feature']);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain('same as head branch');
    expect(pr(uuid).base_ref).toBe('main');
  });

  test('a plain update leaves the title, base and head alone', async () => {
    const uuid = createUpdatePR();

    const result = await runCli(['update', uuid]);

    expect(result.code).toBe(0);
    expect(result.output).toContain(`PR #${uuid} updated to revision 2`);
    expect(pr(uuid).title).toBe('Original title');
    expect(pr(uuid).base_ref).toBe('main');
    expect(pr(uuid).head_ref).toBe('feature');
    expect(getLatestDiff(uuid) ?? '').toContain('feature.txt');
  });

  test('update resets the status to pending', async () => {
    const uuid = createUpdatePR();
    await runCli(['close', uuid, '--merged', '-y']);

    await runCli(['update', uuid]);

    expect(pr(uuid).status).toBe(PullRequestStatus.Pending);
  });

  test('update keeps an approval when a rebase leaves the changes the same', async () => {
    const uuid = createUpdatePR();
    await runCli(['update', uuid]);
    updatePRStatus(uuid, PullRequestStatus.Approved);

    git(repo, ['checkout', '-q', 'main']);
    writeFile(repo, 'main.txt', 'main moves on\n');
    commitAll(repo, 'main commit');
    git(repo, ['checkout', '-q', 'feature']);
    git(repo, ['rebase', '-q', 'main']);

    const result = await runCli(['update', uuid]);

    expect(result.code).toBe(0);
    expect(flat(result.output)).toContain('Status kept at approved: the changes are the same');
    expect(pr(uuid).status).toBe(PullRequestStatus.Approved);
    expect(pr(uuid).head_commit).toBe(git(repo, ['rev-parse', 'feature']));
  });

  test('update resets an approval when the changes differ', async () => {
    const uuid = createUpdatePR();
    await runCli(['update', uuid]);
    updatePRStatus(uuid, PullRequestStatus.Approved);

    writeFile(repo, 'feature.txt', 'feature work, changed\n');
    commitAll(repo, 'feature fixup');

    const result = await runCli(['update', uuid]);

    expect(flat(result.output)).toContain('Status reset to pending for re-review');
    expect(pr(uuid).status).toBe(PullRequestStatus.Pending);
  });

  test('update resets changes_requested even when the changes are the same', async () => {
    const uuid = createUpdatePR();
    await runCli(['update', uuid]);
    updatePRStatus(uuid, PullRequestStatus.ChangesRequested);

    await runCli(['update', uuid]);

    expect(pr(uuid).status).toBe(PullRequestStatus.Pending);
  });

  test('--head repoints the PR and re-diffs from it', async () => {
    const uuid = createUpdatePR();
    addBranch('feature-v2', 'rewrite.txt');

    const result = await runCli(['update', uuid, '--head', 'feature-v2']);

    expect(result.code).toBe(0);
    expect(pr(uuid).head_ref).toBe('feature-v2');
    expect(pr(uuid).head_commit).toBe(git(repo, ['rev-parse', 'feature-v2']));
    // Base is untouched, and the diff is now the new head's work, not the
    // branch the PR was opened from.
    expect(pr(uuid).base_ref).toBe('main');
    const diff = getLatestDiff(uuid) ?? '';
    expect(diff).toContain('rewrite.txt');
    expect(diff).not.toContain('feature.txt');
  });

  test('-h is --head', async () => {
    const uuid = createUpdatePR();
    addBranch('feature-v2', 'rewrite.txt');

    const result = await runCli(['update', uuid, '-h', 'feature-v2']);

    expect(result.code).toBe(0);
    expect(pr(uuid).head_ref).toBe('feature-v2');
  });

  test('--head and --base can change in one call', async () => {
    const uuid = createUpdatePR();
    addBranch('feature-v2', 'rewrite.txt');

    const result = await runCli(['update', uuid, '--base', 'release', '--head', 'feature-v2']);

    expect(result.code).toBe(0);
    expect(pr(uuid).base_ref).toBe('release');
    expect(pr(uuid).head_ref).toBe('feature-v2');
    const diff = getLatestDiff(uuid) ?? '';
    expect(diff).toContain('rewrite.txt');
    // Three-dot diff against the merge base, so release's own commit isn't
    // reported as something this PR deletes.
    expect(diff).not.toContain('release.txt');
  });

  test('an unknown head is rejected without changing the PR', async () => {
    const uuid = createUpdatePR();

    const result = await runCli(['update', uuid, '--head', 'no-such-branch']);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain('not found');
    expect(pr(uuid).head_ref).toBe('feature');
    expect(getLatestDiff(uuid)).toBe('original diff');
  });

  test('a head equal to the base is rejected', async () => {
    const uuid = createUpdatePR();

    const result = await runCli(['update', uuid, '--head', 'main']);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain('same as head branch');
    expect(pr(uuid).head_ref).toBe('feature');
  });

  test('a head matching a new base in the same call is rejected', async () => {
    // Neither option is invalid on its own here, only the combination, so
    // the check has to use the new base rather than the stored one.
    const uuid = createUpdatePR();

    const result = await runCli(['update', uuid, '--base', 'release', '--head', 'release']);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain('same as head branch');
    expect(pr(uuid).base_ref).toBe('main');
    expect(pr(uuid).head_ref).toBe('feature');
    expect(getLatestDiff(uuid)).toBe('original diff');
  });

  test('--repo moves the PR to another checkout', async () => {
    const uuid = createUpdatePR();
    const worktree = path.join(fs.mkdtempSync(path.join(path.dirname(repo), 'wt-')), 'worktree');
    git(repo, ['worktree', 'add', '--detach', worktree, 'main']);

    const result = await runCli(['update', uuid, '--repo', worktree]);

    expect(result.code).toBe(0);
    expect(result.output).toContain('Repository:');
    expect(pr(uuid).repo_path).toBe(fs.realpathSync(worktree));
    expect(getLatestDiff(uuid) ?? '').toContain('feature.txt');
  });

  test('--repo naming the current checkout changes nothing', async () => {
    const uuid = createUpdatePR();

    const result = await runCli(['update', uuid, '--repo', repo]);

    expect(result.code).toBe(0);
    expect(result.output).not.toContain('Repository:');
    expect(pr(uuid).repo_path).toBe(repo);
  });

  test("--repo missing the PR's branches is rejected without moving it", async () => {
    // Base and head are unchanged here, but a different checkout still has
    // to have them; this one only has main.
    const uuid = createUpdatePR();
    const other = makeRepo();

    const result = await runCli(['update', uuid, '--repo', other]);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain("Head branch 'feature' not found");
    expect(pr(uuid).repo_path).toBe(repo);
    expect(getLatestDiff(uuid)).toBe('original diff');
  });

  // A clone of `repo` next to it, with both of the PR's branches and an
  // extra commit on feature, its origin set to `url`. `repo`'s origin is
  // set to the same repository in another URL form.
  function cloneWithBranches(url = 'https://github.com/owner/project'): string {
    git(repo, ['remote', 'add', 'origin', 'git@github.com:owner/project.git']);
    const clone = `${repo}-2`;
    git(path.dirname(repo), ['clone', '-q', repo, clone]);
    git(clone, ['config', 'user.name', 'Test']);
    git(clone, ['config', 'user.email', 'test@example.com']);
    git(clone, ['config', 'commit.gpgsign', 'false']);
    git(clone, ['remote', 'set-url', 'origin', url]);
    // `repo` has feature checked out, so the clone has only that branch.
    git(clone, ['branch', '-q', 'main', 'origin/main']);
    writeFile(clone, 'clone.txt', 'clone work\n');
    commitAll(clone, 'clone commit');
    return fs.realpathSync(clone);
  }

  test('run in another clone of the project, moves the PR there', async () => {
    const uuid = createUpdatePR();
    const clone = cloneWithBranches();

    const result = await runCli(['update', uuid], { cwd: clone });

    expect(result.code).toBe(0);
    expect(result.output).toContain('Moving the PR to');
    expect(result.output).toContain('Repository:');
    expect(pr(uuid).repo_path).toBe(clone);
    expect(getLatestDiff(uuid) ?? '').toContain('clone.txt');
  });

  test("run in another clone without the PR's head branch, keeps the PR and says why", async () => {
    const uuid = createUpdatePR();
    const clone = cloneWithBranches();
    git(clone, ['checkout', '-q', 'main']);
    git(clone, ['branch', '-q', '-D', 'feature']);

    const result = await runCli(['update', uuid], { cwd: clone });

    expect(result.code).toBe(0);
    expect(flat(result.output)).toContain('it has no branch feature');
    expect(pr(uuid).repo_path).toBe(repo);
    expect(getLatestDiff(uuid) ?? '').not.toContain('clone.txt');
  });

  test('run in a clone of another repository, keeps the PR', async () => {
    const uuid = createUpdatePR();
    const clone = cloneWithBranches('https://github.com/owner/fork');

    const result = await runCli(['update', uuid], { cwd: clone });

    expect(result.code).toBe(0);
    expect(result.output).not.toContain('Moving the PR');
    expect(pr(uuid).repo_path).toBe(repo);
  });

  test('run in another worktree of the repository, keeps the PR', async () => {
    const uuid = createUpdatePR();
    const worktree = path.join(fs.mkdtempSync(path.join(path.dirname(repo), 'wt-')), 'worktree');
    git(repo, ['worktree', 'add', '--detach', worktree, 'main']);

    const result = await runCli(['update', uuid], { cwd: worktree });

    expect(result.code).toBe(0);
    expect(result.output).not.toContain('Moving the PR');
    expect(pr(uuid).repo_path).toBe(repo);
  });

  test('a removed checkout suggests --repo', async () => {
    const uuid = createPR(
      path.join(path.dirname(repo), 'removed-worktree'),
      'Orphaned',
      'main',
      'feature',
      'a',
      'b',
      'original diff',
    );

    const result = await runCli(['update', uuid]);

    expect(result.code).toBe(1);
    expect(result.output).toContain('Not a git repository');
    expect(result.output).toContain('--repo');
  });
});

describe('update with orphaned threads', () => {
  let repo: string;
  let uuid: string;

  /** main, plus a feature branch that changes line two of app.py. */
  beforeEach(() => {
    repo = makeRepo();
    writeFile(repo, 'app.py', 'one\ntwo\nthree\n');
    commitAll(repo, 'base commit');
    git(repo, ['checkout', '-q', '-b', 'feature']);
    writeFile(repo, 'app.py', 'one\nTWO\nthree\n');
    commitAll(repo, 'shout two');
    uuid = createPR(
      repo,
      'PR',
      'main',
      'feature',
      git(repo, ['rev-parse', 'main']),
      git(repo, ['rev-parse', 'feature']),
      'd',
    );
  });

  function rewriteAwayLineTwo(): void {
    writeFile(repo, 'app.py', 'one\nthree\nfour\n');
    git(repo, ['commit', '-q', '--amend', '-am', 'drop two, add four']);
  }

  test('lists the open threads it orphaned', async () => {
    const openUuid = comment(uuid, 'Why shout?', 'app.py', 2);
    const resolvedUuid = comment(uuid, 'Settled already', 'app.py', 2);
    resolveComment(resolvedUuid);
    rewriteAwayLineTwo();

    const result = await runCli(['update', uuid]);

    expect(result.code).toBe(0);
    expect(result.output).toContain("1 open comment thread(s) couldn't be re-anchored");
    expect(result.output).toContain(openUuid);
    expect(result.output).toContain('Why shout?');
    expect(result.output).not.toContain(resolvedUuid);
    expect(flat(result.output)).toContain(`claude-reviewer move ${uuid}`);
    expect(getComments(uuid).find((c) => c.uuid === openUuid)?.status).toBe('orphaned');
  });

  test('does not repeat threads orphaned earlier', async () => {
    comment(uuid, 'Why shout?', 'app.py', 2);
    rewriteAwayLineTwo();
    await runCli(['update', uuid]);
    git(repo, ['commit', '-q', '--amend', '-m', 'reworded']);

    const result = await runCli(['update', uuid]);

    expect(result.code).toBe(0);
    expect(result.output).not.toContain("couldn't be re-anchored");
  });
});
