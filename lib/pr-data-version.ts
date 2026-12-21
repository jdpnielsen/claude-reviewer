import { createHash } from 'crypto';

import {
  getCommentsWithReplies,
  getLinkedRefs,
  getReviewedChanges,
  getReviewedCommitMessages,
  getReviewedFiles,
  listOpenPRs,
  type PullRequest,
} from './database';
import { idCandidates } from './github-refs';

/**
 * A hash of the database rows that GET /api/prs/[id] reads for a PR: the PR
 * row, its comments and replies, its reviewed marks, the open PRs of its repo
 * (which make up its stack) and the PRs and comments its prose links to.
 * Any write to those rows changes the hash, so the PR page polls this instead
 * of the whole PR and fetches the PR again only when the hash changes.
 *
 * A change made only in git, such as a branch in the stack moving, is not
 * part of the hash.
 */
export function getPRDataVersion(pr: PullRequest): string {
  const comments = getCommentsWithReplies(pr.uuid);
  const prose = [
    pr.description,
    ...comments.flatMap(({ comment, replies }) => [
      comment.content,
      ...replies.map((r) => r.content),
    ]),
  ];
  const openPRs = listOpenPRs(pr.repo_path).map((p) => [
    p.uuid,
    p.status,
    p.title,
    p.head_ref,
    p.base_ref,
    p.head_commit,
  ]);
  return createHash('sha1')
    .update(
      JSON.stringify([
        pr,
        comments,
        getReviewedFiles(pr.uuid),
        getReviewedCommitMessages(pr.uuid),
        getReviewedChanges(pr.uuid),
        openPRs,
        getLinkedRefs(idCandidates(prose)),
      ]),
    )
    .digest('hex');
}
