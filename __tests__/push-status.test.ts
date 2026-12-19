import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { PushStatus } from '../lib/enum';
import { getPushStatus } from '../lib/git';

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf-8', stdio: 'pipe' }).trim();
}

function commit(cwd: string, name: string): void {
  fs.writeFileSync(path.join(cwd, name), `${name}\n`);
  runGit(cwd, ['add', name]);
  runGit(cwd, ['commit', '-m', name]);
}

describe('getPushStatus', () => {
  let tmpDir: string;
  let remoteDir: string;
  let repoDir: string;

  // A clone of a bare remote, with main pushed and a local branch "feature"
  // one commit ahead of main. Repository config overrides the user's global
  // push.default and push.autoSetupRemote, which getPushStatus depends on.
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-reviewer-push-status-'));
    remoteDir = path.join(tmpDir, 'remote.git');
    repoDir = path.join(tmpDir, 'repo');
    runGit(tmpDir, ['init', '--bare', '-b', 'main', remoteDir]);
    runGit(tmpDir, ['init', '-b', 'main', repoDir]);
    runGit(repoDir, ['config', 'user.email', 'test@example.com']);
    runGit(repoDir, ['config', 'user.name', 'Test User']);
    runGit(repoDir, ['config', 'push.default', 'simple']);
    runGit(repoDir, ['config', 'push.autoSetupRemote', 'false']);
    runGit(repoDir, ['remote', 'add', 'origin', remoteDir]);
    commit(repoDir, 'base.txt');
    runGit(repoDir, ['push', '-q', '-u', 'origin', 'main']);
    runGit(repoDir, ['checkout', '-q', '-b', 'feature']);
    commit(repoDir, 'a.txt');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('is NotPushed for a branch with no remote-tracking branch', () => {
    expect(getPushStatus(repoDir, 'feature')).toEqual({
      status: PushStatus.NotPushed,
      remoteBranch: null,
      ahead: 0,
      behind: 0,
    });
  });

  test('is InSync after a push that sets the upstream', () => {
    runGit(repoDir, ['push', '-q', '-u', 'origin', 'feature']);
    expect(getPushStatus(repoDir, 'feature')).toEqual({
      status: PushStatus.InSync,
      remoteBranch: 'origin/feature',
      ahead: 0,
      behind: 0,
    });
  });

  test('compares with <remote>/<branch> when no upstream is set', () => {
    runGit(repoDir, ['push', '-q', 'origin', 'feature']);
    commit(repoDir, 'b.txt');
    expect(getPushStatus(repoDir, 'feature')).toEqual({
      status: PushStatus.Ahead,
      remoteBranch: 'origin/feature',
      ahead: 1,
      behind: 0,
    });
  });

  test('compares with the push destination, not an upstream on another branch', () => {
    runGit(repoDir, ['config', 'push.default', 'current']);
    runGit(repoDir, ['branch', '-q', '--set-upstream-to', 'origin/main', 'feature']);
    expect(getPushStatus(repoDir, 'feature').status).toBe(PushStatus.NotPushed);

    runGit(repoDir, ['push', '-q', 'origin', 'feature']);
    expect(getPushStatus(repoDir, 'feature')).toMatchObject({
      status: PushStatus.InSync,
      remoteBranch: 'origin/feature',
    });
  });

  test('is Behind when the remote branch has commits the local branch lacks', () => {
    runGit(repoDir, ['push', '-q', '-u', 'origin', 'feature']);
    commit(repoDir, 'b.txt');
    runGit(repoDir, ['push', '-q']);
    runGit(repoDir, ['reset', '-q', '--hard', 'HEAD~1']);
    expect(getPushStatus(repoDir, 'feature')).toMatchObject({
      status: PushStatus.Behind,
      ahead: 0,
      behind: 1,
    });
  });

  test('is Diverged after a rebase that is not force-pushed', () => {
    runGit(repoDir, ['push', '-q', '-u', 'origin', 'feature']);
    runGit(repoDir, ['commit', '-q', '--amend', '-m', 'a.txt, reworded']);
    expect(getPushStatus(repoDir, 'feature')).toMatchObject({
      status: PushStatus.Diverged,
      ahead: 1,
      behind: 1,
    });
  });

  test('is RemoteDeleted when the upstream was deleted on the remote and pruned', () => {
    runGit(repoDir, ['push', '-q', '-u', 'origin', 'feature']);
    runGit(remoteDir, ['branch', '-D', 'feature']);
    runGit(repoDir, ['fetch', '-q', '--prune']);
    expect(getPushStatus(repoDir, 'feature')).toEqual({
      status: PushStatus.RemoteDeleted,
      remoteBranch: 'origin/feature',
      ahead: 0,
      behind: 0,
    });
  });

  test('uses the only remote when it is not called origin', () => {
    runGit(repoDir, ['remote', 'rename', 'origin', 'upstream']);
    runGit(repoDir, ['push', '-q', 'upstream', 'feature']);
    expect(getPushStatus(repoDir, 'feature')).toMatchObject({
      status: PushStatus.InSync,
      remoteBranch: 'upstream/feature',
    });
  });

  test('is Unknown for a repository with no remote', () => {
    runGit(repoDir, ['remote', 'remove', 'origin']);
    expect(getPushStatus(repoDir, 'feature').status).toBe(PushStatus.Unknown);
  });

  test('is Unknown for a missing branch or repository', () => {
    expect(getPushStatus(repoDir, 'no-such-branch').status).toBe(PushStatus.Unknown);
    expect(getPushStatus(repoDir, 'feat*').status).toBe(PushStatus.Unknown);
    expect(getPushStatus(path.join(tmpDir, 'gone'), 'feature').status).toBe(PushStatus.Unknown);
  });
});
