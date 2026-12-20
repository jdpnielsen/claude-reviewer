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
import { closeDatabase, createPR } from '../lib/database';
import { groupRepoPathsByProject } from '../lib/projects';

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
