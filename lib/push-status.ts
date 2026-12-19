import { PushStatus } from './enum';

// Client-safe (no git) types and text for a branch's push status, which
// getPushStatus in lib/git.ts computes.

export type PushInfo = {
  status: PushStatus;
  // The remote-tracking branch compared against, such as "origin/feature",
  // or null when there is none to compare against.
  remoteBranch: string | null;
  // Commits on the local branch that the remote-tracking branch lacks, and
  // the other way round.
  ahead: number;
  behind: number;
};

const commits = (n: number) => `${n} ${n === 1 ? 'commit' : 'commits'}`;

/** A few words for a list column, such as "2 ahead" or "in sync". */
export function pushStatusLabel({ status, ahead, behind }: PushInfo): string {
  switch (status) {
    case PushStatus.NotPushed:
      return 'not pushed';
    case PushStatus.RemoteDeleted:
      return 'remote deleted';
    case PushStatus.InSync:
      return 'in sync';
    case PushStatus.Ahead:
      return `${ahead} ahead`;
    case PushStatus.Behind:
      return `${behind} behind`;
    case PushStatus.Diverged:
      return `${ahead} ahead, ${behind} behind`;
    case PushStatus.Unknown:
      return 'unknown';
  }
}

/** A sentence with the remote branch and the counts, for a tooltip. */
export function describePushStatus({ status, remoteBranch, ahead, behind }: PushInfo): string {
  const remote = remoteBranch ?? 'the remote branch';
  switch (status) {
    case PushStatus.NotPushed:
      return 'Not pushed: the branch has no remote-tracking branch';
    case PushStatus.RemoteDeleted:
      return `${remote} was deleted on the remote`;
    case PushStatus.InSync:
      return `In sync with ${remote}`;
    case PushStatus.Ahead:
      return `${commits(ahead)} ahead of ${remote}: push to update it`;
    case PushStatus.Behind:
      return `${commits(behind)} behind ${remote}`;
    case PushStatus.Diverged:
      return (
        `Diverged from ${remote}: ${commits(ahead)} ahead, ${commits(behind)} behind. ` +
        'After a rebase, a force-push replaces the remote branch'
      );
    case PushStatus.Unknown:
      return 'Push status unknown: the repository, the branch or a remote is missing';
  }
}
