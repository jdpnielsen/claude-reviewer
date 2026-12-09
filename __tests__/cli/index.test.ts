// @vitest-environment node
import { createPR } from '../../lib/database';
import { runCli } from './harness';

describe('claude-reviewer', () => {
  test('--version prints the package version', async () => {
    const result = await runCli(['--version']);
    expect(result.code).toBe(0);
    expect(result.output.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  test('an unknown command exits 2', async () => {
    const result = await runCli(['no-such-command']);
    expect(result.code).toBe(2);
  });
});

describe('status', () => {
  test('prints the PR status', async () => {
    const uuid = createPR('/tmp/repo', 'T', 'main', 'feature', 'a', 'b', '');

    const result = await runCli(['status', uuid]);

    expect(result.code).toBe(0);
    expect(result.output).toBe('pending\n');
  });

  test('exits 1 for an unknown PR', async () => {
    const result = await runCli(['status', 'nope']);
    expect(result.code).toBe(1);
    expect(result.output).toContain("Error: PR 'nope' not found");
  });
});
