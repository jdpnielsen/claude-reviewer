// @vitest-environment node
import fs from 'fs';
import os from 'os';
import path from 'path';

import { SKILLS_DIR } from '../../cli/commands/skills';
import { runCli } from './harness';

function installedDir(): string {
  return path.join(os.homedir(), '.claude', 'skills');
}

describe('skills list', () => {
  test('lists every bundled skill', async () => {
    const result = await runCli(['skills', 'list']);

    expect(result.code).toBe(0);
    expect(result.output).toContain('Bundled Skills');
    for (const name of ['claude-reviewer', 'claude-reviewer-always']) {
      expect(result.output).toContain(name);
    }
  });
});

describe('skills install', () => {
  test('installs every skill under ~/.claude/skills by default', async () => {
    const result = await runCli(['skills', 'install']);

    expect(result.code).toBe(0);
    expect(fs.readFileSync(path.join(installedDir(), 'claude-reviewer', 'SKILL.md'), 'utf-8')).toBe(
      fs.readFileSync(path.join(SKILLS_DIR, 'claude-reviewer', 'SKILL.md'), 'utf-8'),
    );
    expect(fs.existsSync(path.join(installedDir(), 'claude-reviewer-always', 'SKILL.md'))).toBe(
      true,
    );
    expect(result.output).toContain('Installed claude-reviewer');
  });

  test('installs only the named skill', async () => {
    const result = await runCli(['skills', 'install', 'claude-reviewer']);

    expect(result.code).toBe(0);
    expect(fs.existsSync(path.join(installedDir(), 'claude-reviewer', 'SKILL.md'))).toBe(true);
    expect(fs.existsSync(path.join(installedDir(), 'claude-reviewer-always'))).toBe(false);
  });

  test('rejects an unknown skill name', async () => {
    const result = await runCli(['skills', 'install', 'not-a-real-skill']);

    expect(result.code).not.toBe(0);
    expect(result.output.toLowerCase()).toContain('unknown skill');
  });

  test('--scope project installs under <repo>/.claude/skills', async () => {
    const repo = fs.mkdtempSync(path.join(os.homedir(), 'repo-'));

    const result = await runCli([
      'skills',
      'install',
      'claude-reviewer',
      '--scope',
      'project',
      '--repo',
      repo,
    ]);

    expect(result.code).toBe(0);
    expect(fs.existsSync(path.join(repo, '.claude', 'skills', 'claude-reviewer', 'SKILL.md'))).toBe(
      true,
    );
  });

  test('reinstalling without --force asks first and skips on no', async () => {
    await runCli(['skills', 'install', 'claude-reviewer']);
    const marker = path.join(installedDir(), 'claude-reviewer', 'marker.txt');
    fs.writeFileSync(marker, 'do not overwrite me');

    const result = await runCli(['skills', 'install', 'claude-reviewer'], { answers: ['n'] });

    expect(result.code).toBe(0);
    expect(result.output.toLowerCase()).toContain('overwrite');
    expect(result.output).toContain('Skipped claude-reviewer');
    expect(fs.existsSync(marker)).toBe(true);
  });

  test('reinstalling with --force overwrites without asking', async () => {
    await runCli(['skills', 'install', 'claude-reviewer']);
    const marker = path.join(installedDir(), 'claude-reviewer', 'marker.txt');
    fs.writeFileSync(marker, 'should be removed');

    const result = await runCli(['skills', 'install', 'claude-reviewer', '--force']);

    expect(result.code).toBe(0);
    expect(fs.existsSync(marker)).toBe(false);
  });
});
