import { execFileSync, spawn, spawnSync } from 'child_process';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { Option, type Command } from 'commander';

import { getPRByUuid } from '../../lib/database';
import { DEFAULT_PORT, REPO_ROOT, exit, fail, getReviewUrl, parseIntOption } from '../context';
import { escape, print } from '../output';

/** Whether something accepts TCP connections on localhost:`port`. */
export function isPortInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: 'localhost' });
    const done = (inUse: boolean) => {
      socket.destroy();
      resolve(inUse);
    };
    socket.setTimeout(1000, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/**
 * The directory to run the web app from: CLAUDE_REVIEWER_WEB_DIR if set,
 * otherwise the claude-reviewer clone this CLI runs from.
 *
 * Returns null if that directory has no Next.js app in it.
 */
export function findWebDir(): string | null {
  const dir = process.env.CLAUDE_REVIEWER_WEB_DIR || REPO_ROOT;
  const isFile = (name: string) =>
    fs.statSync(path.join(dir, name), { throwIfNoEntry: false })?.isFile() ?? false;
  return isFile('package.json') && isFile('next.config.ts') ? dir : null;
}

/** Whether something is listening on the web UI's port. */
export function isWebUiRunning(port: number = DEFAULT_PORT): Promise<boolean> {
  return serverDeps.isPortInUse(port);
}

/** Path to the PID file of the web server `serve` started on `port`. */
export function getLocalServerPidFile(port: number): string {
  return path.join(os.homedir(), '.claude-reviewer', `local-server-${port}.pid`);
}

/** Run a command in `cwd` with its output on the terminal; fail if it exits non-zero. */
function runChecked(command: string, args: string[], cwd: string): void {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    const reason = result.error ? result.error.message : `exit code ${result.status}`;
    fail(`\`${escape([command, ...args].join(' '))}\` failed (${escape(reason)})`);
  }
}

/**
 * Run the web server from `webDir` with pnpm: a production build
 * (`pnpm run start`, building first if there is no .next yet), or with `dev`
 * the Next.js dev server. Returns when the server exits.
 */
export async function runLocalServer(port: number, webDir: string, dev = false): Promise<void> {
  print(`[bold]Starting web server on port ${port}...[/bold]`);
  print(`[dim]Working directory: ${escape(webDir)}[/dim]`);

  if (!fs.existsSync(path.join(webDir, 'node_modules'))) {
    print('[yellow]Installing dependencies...[/yellow]');
    runChecked('pnpm', ['install', '--frozen-lockfile'], webDir);
  }

  if (!dev && !fs.existsSync(path.join(webDir, '.next'))) {
    print('[yellow]Building application...[/yellow]');
    runChecked('pnpm', ['run', 'build'], webDir);
  }

  print(`[green]Starting server at http://localhost:${port}[/green]`);

  const pidFile = getLocalServerPidFile(port);
  fs.mkdirSync(path.dirname(pidFile), { recursive: true });

  // detached starts a new session, so the whole pnpm -> next-server tree
  // shares one process group, which `stop` kills as a unit even if this CLI
  // process exits.
  const child = spawn('pnpm', ['run', dev ? 'dev' : 'start'], {
    cwd: webDir,
    env: { ...process.env, PORT: String(port) },
    stdio: 'inherit',
    detached: true,
  });
  if (child.pid !== undefined) fs.writeFileSync(pidFile, String(child.pid));

  // The child is in its own session, so Ctrl+C sends SIGINT to this process only.
  const onInterrupt = () => {
    print('\n[yellow]Server stopped[/yellow]');
    child.kill('SIGTERM');
  };
  process.on('SIGINT', onInterrupt);
  try {
    await new Promise<void>((resolve) => {
      child.once('exit', () => resolve());
      child.once('error', (error) => {
        print(`[red]Error: ${escape(error.message)}[/red]`);
        resolve();
      });
    });
  } finally {
    process.off('SIGINT', onInterrupt);
    fs.rmSync(pidFile, { force: true });
  }
}

/** The process group of `pid`, or null if there is no such process. */
function getProcessGroup(pid: number): number | null {
  try {
    const output = execFileSync('ps', ['-o', 'pgid=', '-p', String(pid)], {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const pgid = Number.parseInt(output.trim(), 10);
    return Number.isNaN(pgid) ? null : pgid;
  } catch {
    return null;
  }
}

/**
 * Stop the web server `serve` started on `port`, if any. Returns whether its
 * process group was sent SIGTERM.
 *
 * Falls back to the process listening on the port if the PID file is
 * missing or invalid, e.g. because the CLI process that started the server
 * was killed or exited without removing it.
 */
export async function stopLocalServer(port: number): Promise<boolean> {
  const pidFile = getLocalServerPidFile(port);
  let pid: number | null = null;

  if (fs.existsSync(pidFile)) {
    const text = fs.readFileSync(pidFile, 'utf-8').trim();
    pid = /^[+-]?\d+$/.test(text) ? Number.parseInt(text, 10) : null;
  }

  if (pid === null && (await serverDeps.isPortInUse(port))) {
    const result = spawnSync('lsof', ['-ti', `tcp:${port}`], { encoding: 'utf-8' });
    const listening = (result.stdout ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => Number.parseInt(p, 10));
    pid = listening[0] ?? null;
  }

  fs.rmSync(pidFile, { force: true });

  if (pid === null) return false;

  const pgid = getProcessGroup(pid);
  if (pgid === null) return false;
  try {
    process.kill(-pgid, 'SIGTERM');
    return true;
  } catch {
    // ESRCH (no such process) or EPERM (owned by another user).
    return false;
  }
}

/** Open `url` in the default browser. */
export function openBrowser(url: string): void {
  const [command, args]: [string, string[]] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '""', url]]
        : ['xdg-open', [url]];
  const child = spawn(command, args, { stdio: 'ignore', detached: true });
  child.on('error', () => {});
  child.unref();
}

/** The functions the commands call, in one object so tests can replace them
 * with vi.spyOn. */
export const serverDeps = {
  isPortInUse,
  isWebUiRunning,
  findWebDir,
  runLocalServer,
  stopLocalServer,
  openBrowser,
};

export function register(program: Command): void {
  program
    .command('serve')
    .description(
      'Start the web UI server.\n\n' +
        'Runs the web app in the clone this CLI runs from with pnpm, building it first if ' +
        "it hasn't been built. Set CLAUDE_REVIEWER_WEB_DIR to run it from another clone. " +
        'Use --dev for the Next.js dev server. Use --check to see whether it is already ' +
        "reachable, without starting anything: exits 0 if it's up, 1 if it's not.",
    )
    .option('-p, --port <port>', 'Port for web UI', parseIntOption, DEFAULT_PORT)
    .option('--dev', 'Run the Next.js dev server instead of a production build')
    // The web UI used to run in Docker unless --local was passed; it now
    // always runs from the clone, so --local is accepted and ignored.
    .addOption(new Option('--local').hideHelp())
    .option('--check', "Only report whether the web UI is reachable; don't start or stop anything")
    .action(async (options: { port: number; dev?: boolean; check?: boolean }) => {
      const { port } = options;
      if (options.check) {
        if (await serverDeps.isWebUiRunning(port)) {
          print(`[green]Web UI is running on port ${port}[/green]`);
          exit(0);
        }
        print(`[yellow]Web UI is not running on port ${port}[/yellow]`);
        exit(1);
      }

      if (await serverDeps.isPortInUse(port)) {
        print(`[red]Error: Port ${port} is already in use[/red]`);
        print('[dim]Try a different port: claude-reviewer serve --port 3457[/dim]');
        exit(1);
      }

      const webDir = serverDeps.findWebDir();
      if (!webDir) {
        fail(
          `No web app found in ${escape(process.env.CLAUDE_REVIEWER_WEB_DIR || REPO_ROOT)}. ` +
            'Set CLAUDE_REVIEWER_WEB_DIR to a clone of the claude-reviewer repo.',
        );
      }

      await serverDeps.runLocalServer(port, webDir, Boolean(options.dev));
    });

  program
    .command('stop')
    .description('Stop the web UI server started by `serve` on the given port.')
    .option(
      '-p, --port <port>',
      'Port the local web server is running on',
      parseIntOption,
      DEFAULT_PORT,
    )
    .action(async (options: { port: number }) => {
      print('[bold]Stopping Claude Reviewer web UI...[/bold]');
      if (await serverDeps.stopLocalServer(options.port)) {
        print('[green]Stopped[/green]');
      } else {
        print('[yellow]No claude-reviewer web UI was running[/yellow]');
      }
    });

  program
    .command('open')
    .description(
      'Open the web UI in your browser.\n\n' +
        "Pass a PR id to open that PR's review page instead of the dashboard. " +
        "Never starts the web UI itself: if it's not reachable, this prints that and " +
        'suggests running `serve` first.',
    )
    .argument('[pr_id]')
    .option('-p, --port <port>', 'Port for web UI', parseIntOption, DEFAULT_PORT)
    .action(async (prId: string | undefined, options: { port: number }) => {
      if (prId && !getPRByUuid(prId)) fail(`PR '${escape(prId)}' not found`);

      if (!(await serverDeps.isWebUiRunning(options.port))) {
        print(`[yellow]Web UI is not running on port ${options.port}[/yellow]`);
        print('[dim]Start it with: claude-reviewer serve[/dim]');
        exit(1);
      }

      const url = getReviewUrl(prId, options.port);
      print(`[green]Opening ${escape(url)}[/green]`);
      serverDeps.openBrowser(url);
    });
}
