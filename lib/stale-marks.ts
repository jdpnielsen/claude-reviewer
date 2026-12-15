// The reviewed marks of a PR that are no longer current, with what they were
// made on and what is there now, for deciding whether a mark an update left
// behind can be re-applied (see lib/reviewed-marks.ts).

import {
  getReviewedCommitMessages,
  getReviewedFiles,
  type PullRequest,
  type ReviewedCommitMessage,
  type ReviewedFile,
} from './database';
import {
  getAutosquashPreview,
  getCommitMessage,
  getCommitMessageHash,
  listCommits,
  type CommitInfo,
} from './git';
import { isMarkCurrent, markChange } from './reviewed-marks';

/** A commit a PR's marks can be scoped to: one of its own, or one its autosquash preview built. */
export type PRCommit = Pick<CommitInfo, 'sha' | 'shortSha' | 'message'>;

/** The PR's own commits, then the commits its autosquash preview built. */
export function listPRCommits(pr: PullRequest): PRCommit[] {
  const own = listCommits(pr.repo_path, pr.base_commit, pr.head_commit);
  const preview = getAutosquashPreview(pr.repo_path, pr.base_commit, pr.head_commit);
  const shas = new Set(own.map((c) => c.sha));
  const built = preview.error === null ? preview.commits.filter((c) => !shas.has(c.sha)) : [];
  return [...own, ...built];
}

export interface StaleFileMark {
  filePath: string;
  /** The commit the mark is scoped to, or null for the PR's whole diff. */
  commitSha: string | null;
  /** That commit's subject, or null when the mark is on the PR's diff or its commit is gone. */
  subject: string | null;
  markedAt: string;
  /** False when the mark's commit is no longer one of the PR's. */
  inPR: boolean;
  /** The file's diff the mark was made on; null when the mark predates storing it. */
  reviewed: string | null;
  /** The file's diff there now; null when it no longer changes the file. */
  current: string | null;
}

export interface StaleMessageMark {
  commitSha: string;
  subject: string | null;
  markedAt: string;
  inPR: boolean;
  /** The message the mark was made on; null when the mark predates storing it. */
  reviewed: string | null;
  /** The commit's message now; null when the commit doesn't resolve. */
  current: string | null;
}

export interface StaleMarks {
  /** How many of the PR's marks are still current. */
  currentCount: number;
  files: StaleFileMark[];
  messages: StaleMessageMark[];
}

function subjectOf(commit: PRCommit | undefined): string | null {
  return commit?.message ?? null;
}

/**
 * The PR's reviewed-file and commit-message marks that no longer match what
 * they were made on. `matches` limits them to marks on the commits it
 * accepts; a mark on the PR's whole diff passes when `matches(null)` does.
 */
export function listStaleMarks(
  pr: PullRequest,
  matches: (commitSha: string | null) => boolean = () => true,
): StaleMarks {
  const commits = new Map(listPRCommits(pr).map((c) => [c.sha, c]));
  const result: StaleMarks = { currentCount: 0, files: [], messages: [] };

  const fileMarks = getReviewedFiles(pr.uuid).filter((m) => matches(m.commit_sha));
  for (const mark of fileMarks) {
    const inPR = mark.commit_sha === null || commits.has(mark.commit_sha);
    if (inPR && isMarkCurrent(pr.repo_path, pr.base_commit, pr.head_commit, mark)) {
      result.currentCount++;
      continue;
    }
    result.files.push(staleFile(pr, mark, inPR, commits));
  }

  const messageMarks = getReviewedCommitMessages(pr.uuid).filter((m) => matches(m.commit_sha));
  for (const mark of messageMarks) {
    const inPR = commits.has(mark.commit_sha);
    if (inPR && getCommitMessageHash(pr.repo_path, mark.commit_sha) === mark.content_hash) {
      result.currentCount++;
      continue;
    }
    result.messages.push(staleMessage(pr, mark, inPR, commits));
  }

  result.files.sort(
    (a, b) =>
      (a.commitSha ?? '').localeCompare(b.commitSha ?? '') || a.filePath.localeCompare(b.filePath),
  );
  return result;
}

function staleFile(
  pr: PullRequest,
  mark: ReviewedFile,
  inPR: boolean,
  commits: Map<string, PRCommit>,
): StaleFileMark {
  const change = inPR
    ? markChange(pr.repo_path, pr.base_commit, pr.head_commit, mark.commit_sha, mark.file_path)
    : null;
  return {
    filePath: mark.file_path,
    commitSha: mark.commit_sha,
    subject: mark.commit_sha ? subjectOf(commits.get(mark.commit_sha)) : null,
    markedAt: mark.marked_at,
    inPR,
    reviewed: mark.diff,
    current: change?.diff ?? null,
  };
}

function staleMessage(
  pr: PullRequest,
  mark: ReviewedCommitMessage,
  inPR: boolean,
  commits: Map<string, PRCommit>,
): StaleMessageMark {
  return {
    commitSha: mark.commit_sha,
    subject: subjectOf(commits.get(mark.commit_sha)),
    markedAt: mark.marked_at,
    inPR,
    reviewed: mark.message,
    current: inPR ? getCommitMessage(pr.repo_path, mark.commit_sha) : null,
  };
}
