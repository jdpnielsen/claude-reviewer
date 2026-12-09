// @vitest-environment node
import { addComment, createPR, deletePR, resolveComment, updatePRStatus } from '../../lib/database';
import { PullRequestStatus } from '../../lib/enum';
import { runCli } from './harness';

// watch sleeps with setTimeout and measures elapsed time with Date.now(), so
// the tests advance fake timers instead of waiting.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

function newPR(): string {
  return createPR('/tmp/repo', 'T', 'main', 'feature', 'a', 'b', '');
}

/** Start `watch`, run `change` after the first poll, then advance time until it exits. */
async function watchUntil(args: string[], change: () => void, ms = 10_000) {
  const running = runCli(['watch', ...args]);
  await vi.advanceTimersByTimeAsync(2000);
  change();
  await vi.advanceTimersByTimeAsync(ms);
  return running;
}

describe('watch', () => {
  test('prints the PR being watched and returns when it is approved', async () => {
    const uuid = newPR();

    const result = await watchUntil([uuid], () => updatePRStatus(uuid, PullRequestStatus.Approved));

    expect(result.code).toBe(0);
    expect(result.output).toContain(`Watching PR #${uuid}`);
    expect(result.output).toContain('Current status: pending');
    expect(result.output).toContain('Waiting for: feedback_given');
    expect(result.output).toContain('Polling every 2s... (Ctrl+C to stop)');
    expect(result.output).toContain('✓ PR approved!');
  });

  test('prints the unresolved comments when changes are requested', async () => {
    const uuid = newPR();
    const open = addComment(uuid, 'a.py', 3, 'please fix');
    const resolved = addComment(uuid, 'b.py', 1, 'already done');
    resolveComment(resolved);

    const result = await watchUntil([uuid], () =>
      updatePRStatus(uuid, PullRequestStatus.ChangesRequested),
    );

    expect(result.code).toBe(0);
    expect(result.output).toContain('✓ Changes requested');
    expect(result.output).toContain('Review comments:');
    expect(result.output).toContain(`a.py:3  · ${open}`);
    expect(result.output).toContain('please fix');
    expect(result.output).not.toContain('already done');
  });

  test('--until approved ignores changes requested', async () => {
    const uuid = newPR();

    const result = await watchUntil(['--until', 'approved', '--timeout', '5', uuid], () =>
      updatePRStatus(uuid, PullRequestStatus.ChangesRequested),
    );

    expect(result.code).toBe(1);
    expect(result.output).not.toContain('✓');
    expect(result.output).toContain('Timeout reached');
  });

  test('--until changes_requested prints the status and the comments', async () => {
    const uuid = newPR();
    addComment(uuid, 'a.py', 3, 'please fix');

    const result = await watchUntil(['--until', 'changes_requested', uuid], () =>
      updatePRStatus(uuid, PullRequestStatus.ChangesRequested),
    );

    expect(result.code).toBe(0);
    expect(result.output).toContain('✓ PR is now changes_requested!');
    expect(result.output).toContain('please fix');
  });

  test('--until any_change returns on a status change and lists unresolved comments', async () => {
    const uuid = newPR();
    addComment(uuid, 'a.py', 3, 'a comment');

    const result = await watchUntil(['-u', 'any_change', uuid], () =>
      updatePRStatus(uuid, PullRequestStatus.Merged),
    );

    expect(result.code).toBe(0);
    expect(result.output).toContain('✓ Change detected!');
    expect(result.output).toContain('Status: merged');
    expect(result.output).toContain('Unresolved comments (1):');
    expect(result.output).toContain('a comment');
  });

  test('--timeout exits 1 when nothing changes', async () => {
    const uuid = newPR();

    const running = runCli(['watch', '--interval', '1', '--timeout', '3', uuid]);
    await vi.advanceTimersByTimeAsync(4000);
    const result = await running;

    expect(result.code).toBe(1);
    expect(result.output).toContain('Polling every 1s...');
    expect(result.output).toContain('Timeout reached');
  });

  test('exits 1 when the PR is deleted', async () => {
    const uuid = newPR();

    const result = await watchUntil([uuid], () => deletePR(uuid));

    expect(result.code).toBe(1);
    expect(result.output).toContain('PR no longer exists');
  });

  test('exits 1 for an unknown PR', async () => {
    const result = await runCli(['watch', 'nope']);

    expect(result.code).toBe(1);
    expect(result.output).toContain("Error: PR 'nope' not found");
  });

  test('rejects an unknown --until value', async () => {
    const uuid = newPR();

    const result = await runCli(['watch', '--until', 'merged', uuid]);

    expect(result.code).toBe(2);
  });
});
