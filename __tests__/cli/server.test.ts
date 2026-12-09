// @vitest-environment node
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

import {
  findWebDir,
  getLocalServerPidFile,
  serverDeps,
  stopLocalServer,
} from '../../cli/commands/server';
import { createPR } from '../../lib/database';
import { flat, runCli } from './harness';

const originalWebDir = process.env.CLAUDE_REVIEWER_WEB_DIR;

afterEach(() => {
  vi.restoreAllMocks();
  if (originalWebDir === undefined) delete process.env.CLAUDE_REVIEWER_WEB_DIR;
  else process.env.CLAUDE_REVIEWER_WEB_DIR = originalWebDir;
});

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.homedir(), 'dir-'));
}

describe('stopLocalServer', () => {
  test('kills the process in the PID file and removes the file', async () => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], {
      detached: true,
      stdio: 'ignore',
    });
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    const pidFile = getLocalServerPidFile(41729);
    fs.mkdirSync(path.dirname(pidFile), { recursive: true });
    fs.writeFileSync(pidFile, String(child.pid));

    try {
      expect(await stopLocalServer(41729)).toBe(true);
      await Promise.race([
        exited,
        new Promise((_, reject) => setTimeout(() => reject(new Error('not killed')), 5000)),
      ]);
      expect(fs.existsSync(pidFile)).toBe(false);
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
  });

  test('returns false when nothing is running', async () => {
    expect(await stopLocalServer(41799)).toBe(false);
  });
});

describe('stop', () => {
  test('prints Stopped when the server serve started was stopped', async () => {
    vi.spyOn(serverDeps, 'stopLocalServer').mockResolvedValue(true);

    const result = await runCli(['stop']);

    expect(result.code).toBe(0);
    expect(result.output).toContain('Stopped');
  });

  test('prints that nothing was running when there was nothing to stop', async () => {
    vi.spyOn(serverDeps, 'stopLocalServer').mockResolvedValue(false);

    const result = await runCli(['stop']);

    expect(result.code).toBe(0);
    expect(result.output).toContain('No claude-reviewer web UI was running');
  });
});

describe('findWebDir', () => {
  test('returns the clone the CLI runs from', () => {
    delete process.env.CLAUDE_REVIEWER_WEB_DIR;

    const webDir = findWebDir();

    expect(webDir).not.toBeNull();
    expect(fs.existsSync(path.join(webDir!, 'cli', 'index.ts'))).toBe(true);
  });

  test('uses CLAUDE_REVIEWER_WEB_DIR', () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'package.json'), '{}');
    fs.writeFileSync(path.join(dir, 'next.config.ts'), '');
    process.env.CLAUDE_REVIEWER_WEB_DIR = dir;

    expect(findWebDir()).toBe(dir);
  });

  test('returns null without a web app', () => {
    process.env.CLAUDE_REVIEWER_WEB_DIR = tempDir();

    expect(findWebDir()).toBeNull();
  });
});

describe('serve', () => {
  function recordStarts(webDir: string | null = '/clone') {
    vi.spyOn(serverDeps, 'isPortInUse').mockResolvedValue(false);
    vi.spyOn(serverDeps, 'findWebDir').mockReturnValue(webDir);
    return vi.spyOn(serverDeps, 'runLocalServer').mockResolvedValue();
  }

  test('runs the web app from the clone', async () => {
    const started = recordStarts();

    const result = await runCli(['serve', '--port', '41800']);

    expect(result.code).toBe(0);
    expect(started.mock.calls).toEqual([[41800, '/clone', false]]);
  });

  test('--dev runs the dev server', async () => {
    const started = recordStarts();

    const result = await runCli(['serve', '--dev']);

    expect(result.code).toBe(0);
    expect(started.mock.calls[0][2]).toBe(true);
  });

  test('accepts --local and runs a production build', async () => {
    const started = recordStarts();

    const result = await runCli(['serve', '--local']);

    expect(result.code).toBe(0);
    expect(started.mock.calls[0][2]).toBe(false);
  });

  test('fails without a web app', async () => {
    const started = recordStarts(null);

    const result = await runCli(['serve']);

    expect(result.code).toBe(1);
    expect(flat(result.output)).toContain('Set CLAUDE_REVIEWER_WEB_DIR to a clone');
    expect(started).not.toHaveBeenCalled();
  });

  test('fails when the port is in use', async () => {
    const started = recordStarts();
    vi.spyOn(serverDeps, 'isPortInUse').mockResolvedValue(true);

    const result = await runCli(['serve']);

    expect(result.code).toBe(1);
    expect(result.output).toContain('Error: Port 41729 is already in use');
    expect(started).not.toHaveBeenCalled();
  });
});

describe('serve --check', () => {
  test('prints running and exits 0', async () => {
    vi.spyOn(serverDeps, 'isWebUiRunning').mockResolvedValue(true);

    const result = await runCli(['serve', '--check']);

    expect(result.code).toBe(0);
    expect(result.output.toLowerCase()).toContain('running');
  });

  test('prints not running and exits non-zero', async () => {
    vi.spyOn(serverDeps, 'isWebUiRunning').mockResolvedValue(false);

    const result = await runCli(['serve', '--check']);

    expect(result.code).not.toBe(0);
    expect(result.output.toLowerCase()).toContain('not running');
  });

  test('does not start anything', async () => {
    vi.spyOn(serverDeps, 'isWebUiRunning').mockResolvedValue(false);
    const started = vi.spyOn(serverDeps, 'runLocalServer').mockResolvedValue();

    const result = await runCli(['serve', '--check']);

    expect(result.code).not.toBe(0);
    expect(started).not.toHaveBeenCalled();
  });
});

describe('open', () => {
  function recordOpens(running: boolean) {
    vi.spyOn(serverDeps, 'isWebUiRunning').mockResolvedValue(running);
    return vi.spyOn(serverDeps, 'openBrowser').mockImplementation(() => {});
  }

  test('opens the dashboard when the web UI is running', async () => {
    const opened = recordOpens(true);

    const result = await runCli(['open']);

    expect(result.code).toBe(0);
    expect(opened.mock.calls).toEqual([['http://localhost:41729']]);
  });

  test("opens a PR's review page", async () => {
    const uuid = createPR('/tmp/repo', 'T', 'main', 'feature', 'a', 'b', '');
    const opened = recordOpens(true);

    const result = await runCli(['open', uuid]);

    expect(result.code).toBe(0);
    expect(opened.mock.calls).toEqual([[`http://localhost:41729/prs/${uuid}`]]);
  });

  test('rejects an unknown PR id without opening anything', async () => {
    const opened = recordOpens(true);

    const result = await runCli(['open', 'not-a-real-pr']);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain("Error: PR 'not-a-real-pr' not found");
    expect(opened).not.toHaveBeenCalled();
  });

  test('suggests serve instead of starting it when not running', async () => {
    const opened = recordOpens(false);
    const started = vi.spyOn(serverDeps, 'runLocalServer').mockResolvedValue();

    const result = await runCli(['open']);

    expect(result.code).not.toBe(0);
    expect(result.output).toContain('claude-reviewer serve');
    expect(opened).not.toHaveBeenCalled();
    expect(started).not.toHaveBeenCalled();
  });
});
