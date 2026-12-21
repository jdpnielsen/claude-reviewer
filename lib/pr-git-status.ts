import type { PullRequest } from './database';
import { countCommits, getPushStatusAsync, isRepoAvailable } from './git';
import { createLimiter } from './limit';
import type { PushInfo } from './push-status';
import { isOpenStatus } from './stack-grouping';

/** The parts of a PR list row that are read from git rather than the database. */
export type PRGitStatus = {
  // null when the PR's checkout is gone, or a commit the PR was stored
  // against no longer exists in it, so the count can't be read from git.
  commit_count: number | null;
  // How the branch compares with its remote-tracking branch (see
  // getPushStatus). null for a closed or merged PR: closing a PR can delete
  // its branch, which would leave every closed PR's status unknown.
  push_status: PushInfo | null;
};

// The PR list requests each row's status separately, so up to a page of
// requests can arrive at once. At most this many PRs are read from git at a
// time.
const limit = createLimiter(4);

/** The PR's PRGitStatus. Resolves rather than rejecting when git fails. */
export function getPRGitStatus(pr: PullRequest): Promise<PRGitStatus> {
  return limit(async () => {
    if (!isRepoAvailable(pr.repo_path)) {
      return { commit_count: null, push_status: null };
    }
    const [commit_count, push_status] = await Promise.all([
      countCommits(pr.repo_path, pr.base_commit, pr.head_commit).catch(() => null),
      isOpenStatus(pr.status) ? getPushStatusAsync(pr.repo_path, pr.head_ref) : null,
    ]);
    return { commit_count, push_status };
  });
}
