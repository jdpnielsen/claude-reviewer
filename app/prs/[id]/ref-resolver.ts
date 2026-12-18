import type { CommitInfo, PRData } from './types';
import { commentHref } from './utils';
import { firstLineOf } from '@/components/pr/comments/firstLineOf';
import type { RefResolver } from '@/lib/github-refs';
import { shortSha } from '@/lib/short-sha';

const ISSUE = /^(?:([\w.-]+\/[\w.-]+))?#(\d+)$/;
const HEX = /^[0-9a-f]{7,40}$/;

// The links for references in the PR's prose (see remarkGitHubRefs):
// - a commit of the PR, by a SHA of 7 or more characters: that commit's diff
// - a rewritten commit in `linkedRefs.relocatedCommits`: the diff of the
//   commit it became, whose short SHA follows the one written
// - a PR, comment or reply id in `linkedRefs`: that PR, or that comment's thread
// - #7 in `githubRepo`, or o/r#7: the GitHub issue or PR
// - a full SHA of another commit in `githubRepo`: the commit on GitHub
export function makeRefResolver({
  prId,
  commits,
  linkedRefs,
  githubRepo,
}: {
  prId: string;
  commits: CommitInfo[];
  linkedRefs: PRData['linkedRefs'];
  githubRepo: string | null;
}): RefResolver {
  const prs = new Map(linkedRefs.prs.map((pr) => [pr.uuid, pr]));
  const comments = new Map(linkedRefs.comments.map((c) => [c.uuid, c]));
  return (ref) => {
    const issue = ISSUE.exec(ref);
    if (issue) {
      const repo = issue[1] ?? githubRepo;
      return repo
        ? { href: `https://github.com/${repo}/issues/${issue[2]}`, text: ref, code: false }
        : null;
    }
    const pr = prs.get(ref);
    if (pr) return { href: `/prs/${pr.uuid}`, text: ref, code: false, title: pr.title };
    const comment = comments.get(ref);
    if (comment) {
      return {
        href: commentHref(comment.pr_uuid, comment.thread_uuid, comment.commit_sha),
        text: ref,
        code: false,
        title: firstLineOf(comment.content),
        commentUuid: comment.pr_uuid === prId ? comment.thread_uuid : undefined,
      };
    }
    if (!HEX.test(ref)) return null;
    const commit = commits.find((c) => c.sha.startsWith(ref));
    if (commit) {
      return {
        href: `/prs/${prId}?commit=${commit.sha}`,
        text: commit.shortSha,
        code: true,
        title: commit.message,
      };
    }
    const relocatedSha = linkedRefs.relocatedCommits[ref];
    const relocated = relocatedSha && commits.find((c) => c.sha === relocatedSha);
    if (relocated) {
      return {
        href: `/prs/${prId}?commit=${relocated.sha}`,
        text: shortSha(ref),
        code: true,
        title: `Rewritten as ${relocated.shortSha}: ${relocated.message}`,
        rewrittenAs: relocated.shortSha,
      };
    }
    return githubRepo && ref.length === 40
      ? {
          href: `https://github.com/${githubRepo}/commit/${ref}`,
          text: shortSha(ref),
          code: true,
          title: ref,
        }
      : null;
  };
}
