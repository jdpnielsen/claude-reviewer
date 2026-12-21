import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// Point the database module at a throwaway DB before its first use, so the
// real ~/.claude-reviewer/data.db stays untouched.
const testDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-reviewer-projects-test-'));
process.env.DATABASE_DIR = testDbDir;
process.env.DATABASE_PATH = path.join(testDbDir, 'test.db');

import { GET as projectsRoute } from '../app/api/projects/route';
import { GET as listPRsRoute } from '../app/api/prs/route';
import { closeDatabase, createPR, getProjectRoots } from '../lib/database';
import {
  groupRepoPathsByProject,
  inSameProject,
  normalizeRemoteUrl,
  recordProjectRoot,
} from '../lib/projects';

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf-8' }).trim();
}

// A repository with one commit. realpath, as git prints resolved paths (on
// macOS the temp directory is under a /var -> /private/var link).
function makeRepo(prefix: string): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  runGit(dir, ['init', '-b', 'main']);
  runGit(dir, ['config', 'user.email', 'test@example.com']);
  runGit(dir, ['config', 'user.name', 'Test User']);
  fs.writeFileSync(path.join(dir, 'file.txt'), 'content\n');
  runGit(dir, ['add', '.']);
  runGit(dir, ['commit', '-m', 'initial']);
  return dir;
}

let repo: string;
let otherRepo: string;
// A worktree inside the repository's directory, as Claude Code creates them.
let nestedWorktree: string;
// A worktree next to the repository.
let siblingWorktree: string;
// A worktree removed with `rm`, so `git worktree list` still includes it.
let unprunedWorktree: string;
// A worktree inside the repository's directory, removed and pruned.
let prunedWorktree: string;
// A directory that never belonged to any known repository.
let unknownPath: string;

beforeAll(() => {
  repo = makeRepo('claude-reviewer-project-');
  otherRepo = makeRepo('claude-reviewer-other-project-');

  nestedWorktree = path.join(repo, '.claude', 'worktrees', 'nested');
  runGit(repo, ['worktree', 'add', '-b', 'nested', nestedWorktree]);

  siblingWorktree = `${repo}-sibling`;
  runGit(repo, ['worktree', 'add', '-b', 'sibling', siblingWorktree]);

  unprunedWorktree = `${repo}-unpruned`;
  runGit(repo, ['worktree', 'add', '-b', 'unpruned', unprunedWorktree]);
  fs.rmSync(unprunedWorktree, { recursive: true, force: true });

  prunedWorktree = path.join(repo, '.claude', 'worktrees', 'pruned');
  runGit(repo, ['worktree', 'add', '-b', 'pruned', prunedWorktree]);
  runGit(repo, ['worktree', 'remove', prunedWorktree]);

  unknownPath = path.join(os.tmpdir(), 'claude-reviewer-unknown-project-gone');
});

afterAll(() => {
  closeDatabase();
  for (const dir of [repo, otherRepo, siblingWorktree, testDbDir]) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('groupRepoPathsByProject', () => {
  test('groups the main checkout with its worktrees, present or removed', () => {
    const projects = groupRepoPathsByProject([
      repo,
      nestedWorktree,
      siblingWorktree,
      unprunedWorktree,
      prunedWorktree,
      otherRepo,
      unknownPath,
    ]);

    const byPath = new Map(projects.map((p) => [p.path, p]));
    expect([...byPath.keys()].sort()).toEqual([repo, otherRepo, unknownPath].sort());
    expect(byPath.get(repo)?.name).toBe(path.basename(repo));
    expect(byPath.get(repo)?.repoPaths.sort()).toEqual(
      [repo, nestedWorktree, siblingWorktree, unprunedWorktree, prunedWorktree].sort(),
    );
    expect(byPath.get(otherRepo)?.repoPaths).toEqual([otherRepo]);
    expect(byPath.get(unknownPath)?.repoPaths).toEqual([unknownPath]);
  });

  test('groups a worktree under its repository when the main checkout has no PR', () => {
    const projects = groupRepoPathsByProject([siblingWorktree]);
    expect(projects).toEqual([
      { path: repo, name: path.basename(repo), repoPaths: [siblingWorktree] },
    ]);
  });

  test('groups a removed and pruned worktree under the repository containing it when the main checkout has no PR', () => {
    const projects = groupRepoPathsByProject([prunedWorktree]);
    expect(projects).toEqual([
      { path: repo, name: path.basename(repo), repoPaths: [prunedWorktree] },
    ]);
  });
});

describe('GET /api/projects and GET /api/prs?project=', () => {
  test('lists projects and the PRs of every checkout of one', async () => {
    const mainUuid = createPR(repo, 'Main', 'main', 'f', 'a', 'b', 'd');
    const worktreeUuid = createPR(nestedWorktree, 'Worktree', 'main', 'f', 'a', 'b', 'd');
    const otherUuid = createPR(otherRepo, 'Other', 'main', 'f', 'a', 'b', 'd');

    const projectsRes = await projectsRoute();
    const { projects } = await projectsRes.json();
    expect(projects.map((p: { path: string }) => p.path).sort()).toEqual([repo, otherRepo].sort());

    const listRes = await listPRsRoute(
      new Request(`http://test/api/prs?project=${encodeURIComponent(repo)}`) as never,
    );
    const uuids = (await listRes.json()).prs.map((pr: { uuid: string }) => pr.uuid);
    expect(uuids.sort()).toEqual([mainUuid, worktreeUuid].sort());
    expect(uuids).not.toContain(otherUuid);

    const unknownRes = await listPRsRoute(
      new Request('http://test/api/prs?project=/no/such/project') as never,
    );
    expect((await unknownRes.json()).prs).toEqual([]);
  });
});

describe('removed worktrees outside the repository', () => {
  const dirs: string[] = [];

  afterAll(() => {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
  });

  // A worktree of `root` next to it, with one commit on its own branch, and
  // a PR created in it. Returns the worktree's path and the commit.
  function worktreeWithPR(root: string, name: string): { worktree: string; commit: string } {
    const worktree = `${root}-${name}`;
    runGit(root, ['worktree', 'add', '-b', name, worktree]);
    fs.writeFileSync(path.join(worktree, `${name}.txt`), `${name}\n`);
    runGit(worktree, ['add', '.']);
    runGit(worktree, ['commit', '-m', name]);
    const commit = runGit(worktree, ['rev-parse', 'HEAD']);
    const base = runGit(worktree, ['rev-parse', 'HEAD^']);
    createPR(worktree, name, 'main', name, base, commit, 'diff');
    return { worktree, commit };
  }

  const removeWorktree = (root: string, worktree: string) =>
    runGit(root, ['worktree', 'remove', '--force', worktree]);

  test('uses the root stored when the PR was created', () => {
    const root = makeRepo('claude-reviewer-stored-project-');
    dirs.push(root);
    const { worktree } = worktreeWithPR(root, 'stored');
    recordProjectRoot(worktree);
    expect(getProjectRoots().get(worktree)).toBe(root);
    removeWorktree(root, worktree);
    // The repository has no PR, so nothing but the stored root links the two.
    fs.rmSync(path.join(root, '.git'), { recursive: true, force: true });

    expect(groupRepoPathsByProject([worktree])).toEqual([
      { path: root, name: path.basename(root), repoPaths: [worktree] },
    ]);
  });

  test("groups a removed and pruned worktree under the repository that has its PRs' commits", () => {
    const root = makeRepo('claude-reviewer-commit-project-');
    // A clone named after the repository, which also has the worktree's commit.
    const clone = `${root}-2`;
    runGit(path.dirname(root), ['clone', '-q', root, clone]);
    runGit(clone, ['config', 'user.email', 'test@example.com']);
    runGit(clone, ['config', 'user.name', 'Test User']);
    const other = makeRepo('claude-reviewer-unrelated-project-');
    dirs.push(root, clone, other);

    const { worktree } = worktreeWithPR(clone, 'feature');
    runGit(root, ['fetch', '-q', clone, 'feature']);
    removeWorktree(clone, worktree);

    const projects = groupRepoPathsByProject([root, clone, other, worktree]);
    expect(projects.find((p) => p.path === clone)?.repoPaths).toEqual([clone, worktree]);
    expect(projects.find((p) => p.path === root)?.repoPaths).toEqual([root]);
    expect(getProjectRoots().get(worktree)).toBe(clone);
  });

  test('leaves a removed worktree whose commits no known repository has in a project of its own', () => {
    const root = makeRepo('claude-reviewer-pruned-commit-project-');
    const other = makeRepo('claude-reviewer-other-commit-project-');
    dirs.push(root, other);
    const { worktree } = worktreeWithPR(root, 'gone');
    removeWorktree(root, worktree);

    expect(groupRepoPathsByProject([other, worktree]).map((p) => p.path)).toEqual(
      [other, worktree].sort((a, b) => path.basename(a).localeCompare(path.basename(b))),
    );
  });
});

describe('normalizeRemoteUrl', () => {
  test.each([
    ['git@github.com:owner/repo.git', 'github.com/owner/repo'],
    ['https://github.com/owner/repo', 'github.com/owner/repo'],
    ['https://user@GitHub.com/owner/repo.git/', 'github.com/owner/repo'],
    ['ssh://git@github.com:22/owner/repo.git', 'github.com/owner/repo'],
    ['/Users/me/repo', null],
    ['../repo', null],
    ['file:///Users/me/repo', null],
  ])('%s', (url, expected) => {
    expect(normalizeRemoteUrl(url)).toBe(expected);
  });
});

describe('clones with the same origin', () => {
  const dirs: string[] = [];

  afterAll(() => {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
  });

  // A repository, a clone of it named `<repo>-2` and an unrelated
  // repository, none with an origin remote.
  function clones(): string[] {
    const root = makeRepo('claude-reviewer-clone-project-');
    const clone = `${root}-2`;
    runGit(path.dirname(root), ['clone', '-q', root, clone]);
    runGit(clone, ['remote', 'remove', 'origin']);
    const other = makeRepo('claude-reviewer-clone-other-');
    dirs.push(root, clone, other);
    return [root, clone, other];
  }

  // Set the origin remote of each repository to the URL at its index, or
  // leave it without one for null.
  function setOrigins(repos: string[], urls: (string | null)[]): void {
    repos.forEach((dir, i) => {
      const url = urls[i];
      if (url !== null) runGit(dir, ['remote', 'add', 'origin', url]);
    });
  }

  test('are one project, named after the clone with the shortest directory name', () => {
    const repos = clones();
    const [root, clone, other] = repos;
    setOrigins(repos, [
      'git@github.com:owner/project.git',
      'https://github.com/owner/project',
      'https://github.com/owner/other',
    ]);

    const projects = groupRepoPathsByProject([clone, root, other]);

    expect(projects.find((p) => p.path === root)).toEqual({
      path: root,
      name: path.basename(root),
      repoPaths: [clone, root],
    });
    expect(projects.find((p) => p.path === other)?.repoPaths).toEqual([other]);
    expect(inSameProject(clone, root)).toBe(true);
    expect(inSameProject(clone, other)).toBe(false);
  });

  test('stay one project after a clone is removed', () => {
    const repos = clones();
    const [root, clone] = repos;
    setOrigins(repos, ['git@github.com:owner/gone.git', 'git@github.com:owner/gone.git', null]);
    groupRepoPathsByProject([root, clone]);
    fs.rmSync(clone, { recursive: true, force: true });

    expect(groupRepoPathsByProject([root, clone]).map((p) => p.repoPaths)).toEqual([[root, clone]]);
  });

  test('without an origin are separate projects', () => {
    const repos = clones();
    const [root, clone] = repos;

    expect(groupRepoPathsByProject([root, clone])).toHaveLength(2);
  });
});
