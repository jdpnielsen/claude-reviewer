import { execFileSync } from 'child_process';
import os from 'os';
import path from 'path';

import {
  getProjectOrigins,
  getProjectRoots,
  listHeadCommitsByRepoPath,
  setProjectOrigin,
  setProjectRoot,
} from './database';
import { isRepoAvailable } from './git';

/**
 * A project is the repository a PR's repo_path belongs to: the main
 * worktree's directory, so a PR created in a linked worktree (such as
 * `<repo>/.claude/worktrees/<name>`) is listed under the same project as one
 * created in the main checkout. Clones whose origin remote has the same URL,
 * such as `dashboard` and `dashboard-2`, are one project, whose path is the
 * clone with the shortest directory name.
 */
export type Project = {
  path: string;
  name: string;
  repoPaths: string[];
};

// The main worktree's directory for an available checkout, from the
// repository's common git directory (`<root>/.git`, shared by every worktree).
// A bare repository's common directory is the repository itself. null when git
// fails in the directory.
function rootFromGit(repoPath: string): string | null {
  try {
    const commonDir = execFileSync(
      'git',
      ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      { cwd: repoPath, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim();
    return path.basename(commonDir) === '.git' ? path.dirname(commonDir) : commonDir;
  } catch {
    return null;
  }
}

// The worktree paths `git worktree list` prints for the repository at `root`,
// including worktrees whose directory was removed but not yet pruned.
function listWorktreePaths(root: string): string[] {
  try {
    const output = execFileSync('git', ['worktree', 'list', '--porcelain'], {
      cwd: root,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return output
      .split('\n')
      .filter((line) => line.startsWith('worktree '))
      .map((line) => line.slice('worktree '.length));
  } catch {
    return [];
  }
}

// The root of the nearest available repository whose directory contains
// `repoPath`, such as the repository a removed `<repo>/.claude/worktrees/<name>`
// worktree belonged to. The search stops below the home directory and the
// filesystem root, so a repository there (such as a dotfiles repository in
// the home directory) is not used.
function rootOfEnclosingRepo(repoPath: string): string | null {
  const home = os.homedir();
  for (let dir = path.dirname(repoPath); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    if (dir === home) return null;
    if (isRepoAvailable(dir)) return rootFromGit(dir);
  }
  return null;
}

// The available roots, among `roots`, whose object store has at least one of
// `commits`. A worktree shares its repository's object store, so the commits
// of PRs created in a removed worktree stay in the repository until git
// prunes them.
function rootsContaining(roots: string[], commits: string[]): string[] {
  if (commits.length === 0) return [];
  return roots.filter((root) => {
    try {
      const output = execFileSync('git', ['cat-file', '--batch-check'], {
        cwd: root,
        input: `${commits.join('\n')}\n`,
        encoding: 'utf-8',
        stdio: ['pipe', 'pipe', 'ignore'],
      });
      // `<sha> commit <size>` for a commit it has, `<sha> missing` for one it hasn't.
      return output.split('\n').some((line) => / commit \d+$/.test(line));
    } catch {
      return false;
    }
  });
}

// The number of characters at the start of `a` and `b` that are the same.
function commonPrefixLength(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

// The root, among the available `roots`, of the repository a gone
// `repoPath` was a worktree of, from the commits of its PRs. When several
// repositories have them, such as clones of one remote, the one whose
// directory name starts with more of the gone directory's name, as with
// `dashboard-2` for `dashboard-2-pin-actions`.
function rootByCommits(repoPath: string, roots: string[], commits: string[]): string | null {
  const name = path.basename(repoPath);
  const score = (root: string) => commonPrefixLength(path.basename(root), name);
  return rootsContaining(roots, commits).sort((a, b) => score(b) - score(a))[0] ?? null;
}

/**
 * The host and path of a remote URL, such as `github.com/owner/repo` for
 * `git@github.com:owner/repo.git` and `https://github.com/owner/repo`. The
 * host is lowercased, and a user, a port, a trailing `.git` and trailing
 * slashes are removed. null for a local path or a `file:` URL.
 */
export function normalizeRemoteUrl(url: string): string | null {
  const trimmed = url.trim();
  let host: string;
  let repoPath: string;
  const scheme = /^([a-z][a-z0-9+.-]*):\/\/([^/]*)(\/.*)?$/i.exec(trimmed);
  if (scheme) {
    if (scheme[1].toLowerCase() === 'file') return null;
    host = scheme[2].replace(/^[^@]*@/, '').replace(/:\d*$/, '');
    repoPath = scheme[3] ?? '';
  } else {
    // scp-like syntax, `[user@]host:path`. A colon after a slash is part of a
    // local path.
    const scp = /^([^/:]+):(.*)$/.exec(trimmed);
    if (!scp) return null;
    host = scp[1].replace(/^[^@]*@/, '');
    repoPath = scp[2];
  }
  repoPath = repoPath
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/, '');
  if (!host || !repoPath) return null;
  return `${host.toLowerCase()}/${repoPath}`;
}

// The normalized URL of the origin remote of the repository at `root`, or
// null when it has none, or git fails there.
function originFromGit(root: string): string | null {
  try {
    const url = execFileSync('git', ['config', '--get', 'remote.origin.url'], {
      cwd: root,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return normalizeRemoteUrl(url);
  } catch {
    return null;
  }
}

// The origin URL of each root, from git for an available root (stored in
// project_origins when it changed) and from project_origins for a gone one.
function originsOf(roots: Iterable<string>): Map<string, string> {
  const stored = getProjectOrigins();
  const origins = new Map<string, string>();
  for (const root of roots) {
    let origin: string | null;
    if (isRepoAvailable(root)) {
      origin = originFromGit(root);
      if (origin !== null && stored.get(root) !== origin) setProjectOrigin(root, origin);
    } else {
      origin = stored.get(root) ?? null;
    }
    if (origin !== null) origins.set(root, origin);
  }
  return origins;
}

// For each root, the root of its project: the root with the shortest
// directory name (then the first alphabetically, by name and then by path)
// among the roots with the same origin URL. A root without an origin URL is
// its own project.
function projectPathsOf(roots: string[]): Map<string, string> {
  const origins = originsOf(roots);
  const byOrigin = new Map<string, string[]>();
  for (const root of roots) {
    const origin = origins.get(root);
    if (origin !== undefined) byOrigin.set(origin, [...(byOrigin.get(origin) ?? []), root]);
  }
  const projectPaths = new Map(roots.map((root) => [root, root]));
  for (const clones of byOrigin.values()) {
    const [first] = [...clones].sort((a, b) => {
      const nameA = path.basename(a);
      const nameB = path.basename(b);
      return nameA.length - nameB.length || nameA.localeCompare(nameB) || a.localeCompare(b);
    });
    for (const clone of clones) projectPaths.set(clone, first);
  }
  return projectPaths;
}

// A checkout's root doesn't change while it exists, so a root read from git
// is cached for the server's lifetime, and stored in repo_projects for when
// the checkout is gone.
const rootCache = new Map<string, string>();

function readRootFromGit(repoPath: string, stored: Map<string, string>): string | null {
  const root = rootFromGit(repoPath);
  if (root === null) return null;
  rootCache.set(repoPath, root);
  if (stored.get(repoPath) !== root) setProjectRoot(repoPath, root);
  return root;
}

/**
 * Store the project root of `repoPath` in repo_projects, for grouping its PRs
 * after the checkout is removed. Does nothing when git fails in the
 * directory.
 */
export function recordProjectRoot(repoPath: string): void {
  readRootFromGit(repoPath, getProjectRoots());
}

/**
 * Group repo paths by project. The root of a path that git can run in comes
 * from git, and is stored in repo_projects. A path that is gone, such as a
 * removed worktree, is assigned to the root stored for it, else to the
 * project whose `git worktree list` output still includes it (the worktree
 * was not pruned), else to the nearest repository whose directory contains
 * it, else to the known repository that has its PRs' head commits, else to a
 * project of its own. A root found for a gone path is stored too. Roots whose
 * origin remotes have the same URL are then merged into one project.
 */
export function groupRepoPathsByProject(repoPaths: string[]): Project[] {
  const stored = getProjectRoots();
  const rootByPath = new Map<string, string>();
  const unresolved: string[] = [];

  for (const repoPath of repoPaths) {
    let root = rootCache.get(repoPath) ?? null;
    if (root === null && isRepoAvailable(repoPath)) root = readRootFromGit(repoPath, stored);
    root ??= stored.get(repoPath) ?? null;
    if (root === null) unresolved.push(repoPath);
    else rootByPath.set(repoPath, root);
  }

  if (unresolved.length > 0) {
    const knownRoots = [...new Set(rootByPath.values())].filter(isRepoAvailable);
    const worktreesByRoot = new Map(knownRoots.map((root) => [root, listWorktreePaths(root)]));
    const headCommits = listHeadCommitsByRepoPath();
    for (const repoPath of unresolved) {
      const root =
        knownRoots.find((known) => worktreesByRoot.get(known)?.includes(repoPath)) ??
        rootOfEnclosingRepo(repoPath) ??
        rootByCommits(repoPath, knownRoots, headCommits.get(repoPath) ?? []);
      if (root !== null) setProjectRoot(repoPath, root);
      rootByPath.set(repoPath, root ?? repoPath);
    }
  }

  const projectPaths = projectPathsOf([...new Set(rootByPath.values())]);
  const projects = new Map<string, Project>();
  for (const [repoPath, root] of rootByPath) {
    const projectPath = projectPaths.get(root) ?? root;
    const project = projects.get(projectPath) ?? {
      path: projectPath,
      name: path.basename(projectPath),
      repoPaths: [],
    };
    project.repoPaths.push(repoPath);
    projects.set(projectPath, project);
  }
  return [...projects.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Whether two checkouts are worktrees of one repository: true when git reads
 * the same main worktree directory in both. false when git fails in either.
 */
export function inSameRepository(repoPath: string, otherPath: string): boolean {
  const root = rootFromGit(repoPath);
  return root !== null && root === rootFromGit(otherPath);
}

/**
 * Whether two checkouts belong to one project, as groupRepoPathsByProject
 * groups them: worktrees of one repository, or clones whose origin remote has
 * the same URL. A gone checkout is matched by the root stored for it.
 */
export function inSameProject(repoPath: string, otherPath: string): boolean {
  return groupRepoPathsByProject([repoPath, otherPath]).length === 1;
}

// The last grouping groupRepoPathsByProjectCached returned, and when.
let lastGrouping: { key: string; at: number; projects: Project[] } | null = null;

/**
 * groupRepoPathsByProject, reusing its result for the same repo paths for up
 * to `maxAgeMs`. A path that is gone is grouped with git commands and
 * filesystem checks on every call to groupRepoPathsByProject, and the PR
 * list's project filter requests the grouping on each load.
 */
export function groupRepoPathsByProjectCached(repoPaths: string[], maxAgeMs = 30_000): Project[] {
  const key = repoPaths.join('\0');
  const now = Date.now();
  if (lastGrouping && lastGrouping.key === key && now - lastGrouping.at < maxAgeMs) {
    return lastGrouping.projects;
  }
  const projects = groupRepoPathsByProject(repoPaths);
  lastGrouping = { key, at: now, projects };
  return projects;
}
