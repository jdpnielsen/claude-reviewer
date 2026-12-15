// @vitest-environment node
import {
  createPR,
  getPRByUuid,
  getReviewedCommitMessages,
  getReviewedFiles,
  setReviewedFile,
  updatePRDiff,
  updatePRStatus,
} from '../../lib/database';
import { PullRequestStatus } from '../../lib/enum';
import { getRefDiff } from '../../lib/git';
import { markFileReviewed } from '../../lib/reviewed-marks';
import { commitAll, flat, git, makeRepo, runCli, writeFile } from './harness';

/** A repo whose `feature` branch adds a.txt in one commit and b.txt in the next. */
function featureRepo(): string {
  const repo = makeRepo();
  git(repo, ['checkout', '-q', '-b', 'feature']);
  writeFile(repo, 'a.txt', 'one\n');
  commitAll(repo, 'add a');
  writeFile(repo, 'b.txt', 'two\n');
  commitAll(repo, 'add b');
  return repo;
}

function createRepoPR(repo: string): string {
  const base = git(repo, ['rev-parse', 'main']);
  const head = git(repo, ['rev-parse', 'feature']);
  return createPR(repo, 'PR', 'main', 'feature', base, head, getRefDiff(repo, base, head));
}

function sha(repo: string, rev: string): string {
  return git(repo, ['rev-parse', rev]);
}

/** Rewrite the feature branch's commits and update the PR to it. */
function rewrite(repo: string, pr: string, edit: () => void): void {
  edit();
  const base = sha(repo, 'main');
  const head = sha(repo, 'feature');
  updatePRDiff(pr, getRefDiff(repo, base, head), head, base);
}

/** Change b.txt in the last commit, amending it. */
function amendB(repo: string, content: string): void {
  writeFile(repo, 'b.txt', content);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '--amend', '--no-edit']);
}

describe('since-reviewed', () => {
  test('lists a file mark whose changes differ, with the diff then and now', async () => {
    const repo = featureRepo();
    const pr = createRepoPR(repo);
    await runCli(['mark-reviewed', pr, 'a.txt', 'b.txt']);
    rewrite(repo, pr, () => amendB(repo, 'two, changed\n'));

    const result = await runCli(['since-reviewed', pr, '-f', 'json']);

    expect(result.code).toBe(0);
    const stale = JSON.parse(result.output);
    expect(stale.currentCount).toBe(1);
    expect(stale.files).toHaveLength(1);
    expect(stale.files[0]).toMatchObject({ filePath: 'b.txt', commitSha: null, inPR: true });
    expect(stale.files[0].reviewed).toContain('+two');
    expect(stale.files[0].current).toContain('+two, changed');
  });

  test('says when every mark is current', async () => {
    const repo = featureRepo();
    const pr = createRepoPR(repo);
    await runCli(['mark-reviewed', pr, 'a.txt']);

    const result = await runCli(['since-reviewed', pr]);

    expect(result.code).toBe(0);
    expect(flat(result.output)).toContain('Every reviewed mark is current (1)');
  });

  test('lists a commit mark and message mark after a reword and an amend', async () => {
    const repo = featureRepo();
    const pr = createRepoPR(repo);
    const addB = sha(repo, 'feature');
    await runCli(['mark-reviewed', pr, '-c', addB.slice(0, 8)]);
    rewrite(repo, pr, () => {
      writeFile(repo, 'b.txt', 'two, changed\n');
      git(repo, ['add', '-A']);
      git(repo, ['commit', '-q', '--amend', '-m', 'add b, reworded']);
    });

    const result = await runCli(['since-reviewed', pr]);

    expect(result.code).toBe(0);
    const output = flat(result.output);
    expect(output).toContain('2 reviewed marks are no longer current; 0 still are');
    expect(output).toContain(`b.txt on ${addB.slice(0, 7)}`);
    expect(output).toContain('(the commit is no longer in the PR)');
    expect(output).toContain('Commit message of');
    expect(output).toContain('add b');
  });

  test('shows a mark made before the diff was stored as not recorded', async () => {
    const repo = featureRepo();
    const pr = createRepoPR(repo);
    setReviewedFile(pr, 'b.txt', null, 'patch:0000');

    const result = await runCli(['since-reviewed', pr]);

    expect(result.code).toBe(0);
    expect(flat(result.output)).toContain('(not recorded: marked before');
    expect(result.output).toContain('+two');
  });

  test('--commit lists only the marks on that commit', async () => {
    const repo = featureRepo();
    const pr = createRepoPR(repo);
    const addA = sha(repo, 'feature~1');
    setReviewedFile(pr, 'a.txt', addA, 'patch:0000');
    setReviewedFile(pr, 'b.txt', null, 'patch:0000');

    const result = await runCli(['since-reviewed', pr, '-c', addA.slice(0, 7), '-f', 'json']);

    const stale = JSON.parse(result.output);
    expect(stale.files.map((f: { filePath: string }) => f.filePath)).toEqual(['a.txt']);
  });
});

describe('mark-reviewed', () => {
  test("marks files on the PR's diff, storing their diff", async () => {
    const repo = featureRepo();
    const pr = createRepoPR(repo);

    const result = await runCli(['mark-reviewed', pr, 'a.txt']);

    expect(result.code).toBe(0);
    const [mark] = getReviewedFiles(pr);
    expect([mark.file_path, mark.commit_sha]).toEqual(['a.txt', null]);
    expect(mark.diff).toContain('+one');
  });

  test('marks a file on one commit', async () => {
    const repo = featureRepo();
    const pr = createRepoPR(repo);
    const addA = sha(repo, 'feature~1');

    const result = await runCli(['mark-reviewed', pr, 'a.txt', '-c', addA.slice(0, 7)]);

    expect(result.code).toBe(0);
    expect(getReviewedFiles(pr).map((m) => [m.file_path, m.commit_sha])).toEqual([['a.txt', addA]]);
  });

  test('marks a whole commit: its files and its message', async () => {
    const repo = featureRepo();
    const pr = createRepoPR(repo);
    const addB = sha(repo, 'feature');

    const result = await runCli(['mark-reviewed', pr, '-c', addB]);

    expect(result.code).toBe(0);
    expect(getReviewedFiles(pr).map((m) => m.file_path)).toEqual(['b.txt']);
    const [message] = getReviewedCommitMessages(pr);
    expect(message.commit_sha).toBe(addB);
    expect(message.message?.trim()).toBe('add b');
  });

  test('--message marks only the message', async () => {
    const repo = featureRepo();
    const pr = createRepoPR(repo);

    const result = await runCli(['mark-reviewed', pr, '-c', sha(repo, 'feature'), '--message']);

    expect(result.code).toBe(0);
    expect(getReviewedFiles(pr)).toEqual([]);
    expect(getReviewedCommitMessages(pr)).toHaveLength(1);
  });

  test('rejects a file the scope does not change', async () => {
    const repo = featureRepo();
    const pr = createRepoPR(repo);

    const result = await runCli(['mark-reviewed', pr, 'b.txt', '-c', sha(repo, 'feature~1')]);

    expect(result.code).not.toBe(0);
    expect(flat(result.output)).toContain("doesn't change b.txt");
    expect(getReviewedFiles(pr)).toEqual([]);
  });

  test('rejects a commit outside the PR', async () => {
    const repo = featureRepo();
    const pr = createRepoPR(repo);

    const result = await runCli(['mark-reviewed', pr, '-c', sha(repo, 'main')]);

    expect(result.code).not.toBe(0);
    expect(flat(result.output)).toContain('is not a commit of this PR');
  });

  test('rejects a call with no files and no commit', async () => {
    const pr = createRepoPR(featureRepo());

    const result = await runCli(['mark-reviewed', pr]);

    expect(result.code).not.toBe(0);
    expect(flat(result.output)).toContain('Name the files to mark');
  });

  test('rejects a closed PR', async () => {
    const pr = createRepoPR(featureRepo());
    updatePRStatus(pr, PullRequestStatus.Closed);

    const result = await runCli(['mark-reviewed', pr, 'a.txt']);

    expect(result.code).not.toBe(0);
  });

  test('--stale re-marks the stale marks that still have changes and skips the rest', async () => {
    const repo = featureRepo();
    const pr = createRepoPR(repo);
    await runCli(['mark-reviewed', pr, 'a.txt', 'b.txt']);
    setReviewedFile(pr, 'gone.txt', null, 'patch:0000');
    rewrite(repo, pr, () => amendB(repo, 'two, changed\n'));

    const result = await runCli(['mark-reviewed', pr, '--stale']);

    expect(result.code).toBe(0);
    const output = flat(result.output);
    expect(output).toContain("Marked b.txt on the PR's diff");
    expect(output).toContain("Skipped gone.txt on the PR's diff: no changes to mark");
    expect(output).toContain('Re-marked 1 reviewed');
    const after = await runCli(['since-reviewed', pr, '-f', 'json']);
    const stale = JSON.parse(after.output);
    expect(stale.files.map((f: { filePath: string }) => f.filePath)).toEqual(['gone.txt']);
    expect(stale.currentCount).toBe(2);
  });
});

describe('markFileReviewed', () => {
  test('stores no diff for a file the scope does not change', () => {
    const pr = createRepoPR(featureRepo());

    markFileReviewed(getPRByUuid(pr)!, 'missing.txt', null);

    const [mark] = getReviewedFiles(pr);
    expect(mark.diff).toBeNull();
  });
});
