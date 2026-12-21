import { NextRequest, NextResponse } from 'next/server';

import type { FileInfo } from '@/app/prs/[id]/types';
import { ClosePRError, closePR } from '@/lib/close-pr';
import { previewKeyedShas, reconcilePreviewComments } from '@/lib/comment-relocation';
import {
  deletePR,
  getPRByUuid,
  getLatestDiff,
  getLinkedRefs,
  resolveRelocatedCommits,
  updatePRStatus,
  updatePRDescription,
  getReviewedChanges,
  getCommentsWithReplies,
  getReviewedCommitMessages,
  getReviewedFiles,
  lookupCommitRelocation,
  toPublicPR,
} from '@/lib/database';
import { splitDiffFiles, withoutWhitespaceChanges } from '@/lib/diff';
import { diffChanges } from '@/lib/diff-changes';
import { PullRequestStatus, ReviewedVia } from '@/lib/enum';
import {
  getAutosquashPreview,
  listCommitsAsync,
  generatedPathsAsync,
  getCommitDiffAsync,
  getCommitMessageHashAsync,
  getRefDiffAsync,
  getGitHubRepo,
  isRepoAvailable,
  type AutosquashPreview,
} from '@/lib/git';
import { idCandidates, shaCandidates } from '@/lib/github-refs';
import { isPatchHash } from '@/lib/patch-hash';
import { getPRDataVersion } from '@/lib/pr-data-version';
import {
  cascadeGroups,
  commitFilePaths,
  deriveReviewedMarks,
  type FileMark,
  type MessageMark,
} from '@/lib/reviewed-cascade';
import {
  allChangesReviewed,
  reviewedChangeIndexes,
  reviewedChangeKeys,
  shownReviewedChangeIndexes,
} from '@/lib/reviewed-changes';
import { isMarkCurrent, prefetchFileChanges } from '@/lib/reviewed-marks';
import { getAdjacentPRs, getStack } from '@/lib/stack';
import { isOpenStatus } from '@/lib/stack-grouping';

type RouteParams = {
  params: Promise<{ id: string }>;
};

// GET /api/prs/[id] - Get PR details
export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const pr = getPRByUuid(id);

    if (!pr) {
      return NextResponse.json({ error: 'PR not found' }, { status: 404 });
    }

    // Read before anything else: after a write made while this request runs,
    // GET /api/prs/[id]/version returns another version than this one, and
    // the page fetches the PR again.
    const version = getPRDataVersion(pr);

    // Every git-backed part of this response needs the PR's checkout to still
    // be there. When it isn't (throwaway worktree removed, clone moved), serve
    // what the database alone can answer - metadata, the stored diff, comments
    // - instead of letting the failed git call 500 the whole PR out of reach,
    // which also took the UI's only route to deleting it. `repoAvailable` lets
    // the client say so and offer that removal.
    const repoAvailable = isRepoAvailable(pr.repo_path);
    const commits = repoAvailable
      ? await listCommitsAsync(pr.repo_path, pr.base_commit, pr.head_commit)
      : [];

    const url = new URL(req.url);
    // A per-commit diff has to be read out of the repo, so with the repo gone
    // the only thing left to show is the cumulative stored diff.
    const commitParam = repoAvailable ? url.searchParams.get('commit') : null;

    // `?view=autosquash` previews the branch as `rebase -i --autosquash`
    // would leave it (see autosquashCommits). `commits` stays the PR's own
    // list either way, and the squashed commits come alongside, as the ones
    // `?commit=` may name. A failure (merge commits, a git too old for
    // merge-tree --merge-base) is reported rather than 500ing, so the page
    // can fall back to the normal view with the reason.
    //
    // The preview's commits can be commented on and marked reviewed too, and
    // whatever is keyed to one is carried over to its successor - the next
    // preview, or the real commit once the author autosquashes for real (see
    // reconcilePreviewComments). That runs here, before anything is read, so
    // the preview is also built whenever something is keyed to one of its
    // commits (cached per head, so the poll doesn't rebuild it).
    const autosquashView = repoAvailable && url.searchParams.get('view') === 'autosquash';
    const keyed = repoAvailable
      ? previewKeyedShas(
          id,
          commits.map((c) => c.sha),
        )
      : [];
    let preview: AutosquashPreview | null = null;
    if (autosquashView || keyed.length > 0) {
      preview = getAutosquashPreview(pr.repo_path, pr.base_commit, pr.head_commit);
      // When something is keyed to a commit the preview no longer has,
      // reconcilePreviewComments looks for each reviewed file's changes in
      // the preview's commits. Their diffs are read here several at once.
      if (preview.error === null && !preview.conflict) {
        const previewShas = preview.commits.map((c) => c.sha);
        if (keyed.some((sha) => !previewShas.includes(sha))) {
          await prefetchFileChanges(pr.repo_path, pr.base_commit, pr.head_commit, previewShas);
        }
      }
      reconcilePreviewComments(id, pr.repo_path, pr.base_commit, pr.head_commit, keyed, preview);
    }
    const autosquash = autosquashView ? preview : null;
    const viewableCommits = autosquash && autosquash.error === null ? autosquash.commits : commits;
    // The preview's own commits - not the PR commits it reuses unchanged -
    // for labelling what's keyed to them outside the preview.
    const previewCommits =
      preview && preview.error === null ? preview.commits.filter((c) => c.rewritten) : [];

    let diff: string | null;
    if (commitParam) {
      if (!viewableCommits.some((c) => c.sha === commitParam)) {
        // The commit may have been rewritten (rebase/amend/force-push) since
        // this link was generated - relocatedTo tells the client where it
        // ended up, if relocateComments() has ever recorded that mapping for
        // this PR. Null means either it's genuinely unknown or was never
        // part of this PR - the client can't tell those apart from this.
        //
        // In the autosquash preview, a PR commit that was folded or rebased
        // lives on as the squashed commit built from it - relocatedTo points
        // there, so turning the preview on keeps the same change on screen.
        const squashedFrom =
          autosquash && autosquash.error === null
            ? autosquash.commits.find(
                (c) =>
                  c.originalSha === commitParam || c.absorbed.some((a) => a.sha === commitParam),
              )
            : undefined;
        const relocatedTo = squashedFrom?.sha ?? lookupCommitRelocation(id, commitParam);
        // Outside the preview, a link to one of its commits (a comment made
        // there) can't be shown here - inAutosquashPreview says to turn the
        // preview on and try again.
        let inAutosquashPreview = false;
        if (!autosquash) {
          const current =
            preview ?? getAutosquashPreview(pr.repo_path, pr.base_commit, pr.head_commit);
          inAutosquashPreview =
            current.error === null && current.commits.some((c) => c.sha === commitParam);
        }
        return NextResponse.json(
          { error: 'Unknown commit for this PR', relocatedTo, inAutosquashPreview },
          { status: 400 },
        );
      }
      diff = await getCommitDiffAsync(pr.repo_path, commitParam);
    } else {
      diff = getLatestDiff(id);
    }

    const comments = getCommentsWithReplies(id);

    // With `?w=1`, the diff served is made with `git diff -w`, without lines
    // that differ only in whitespace, from the same range as `diff` above.
    // Reviewed marks are still computed on `diff`. Making it needs the repo,
    // so without the repo the full diff is served and whitespaceHidden is
    // false.
    const whitespaceHidden = repoAvailable && url.searchParams.get('w') === '1';
    const storedMessageMarks = getReviewedCommitMessages(id);
    // The git reads that don't depend on each other run at once.
    const [whitespaceDiff, messageHashes] = await Promise.all([
      whitespaceHidden
        ? commitParam
          ? getCommitDiffAsync(pr.repo_path, commitParam, { ignoreWhitespace: true })
          : getRefDiffAsync(pr.repo_path, pr.base_commit, pr.head_commit, {
              ignoreWhitespace: true,
            })
        : null,
      Promise.all(
        storedMessageMarks.map((r) =>
          repoAvailable ? getCommitMessageHashAsync(pr.repo_path, r.commit_sha) : null,
        ),
      ),
    ]);
    const sections = splitDiffFiles(diff || '');
    const shown =
      whitespaceDiff === null ? null : withoutWhitespaceChanges(diff || '', whitespaceDiff);
    const shownSections = shown ? splitDiffFiles(shown.diff) : sections;
    // A file is `generated` when the repo's .gitattributes at the commit
    // shown mark it `linguist-generated`. Without the repo, no file is.
    const generated = new Set(
      repoAvailable
        ? await generatedPathsAsync(
            pr.repo_path,
            commitParam ?? pr.head_commit,
            shownSections.map((section) => section.info.path),
          )
        : [],
    );
    const files: FileInfo[] = shownSections.map((section) =>
      generated.has(section.info.path) ? { ...section.info, generated: true } : section.info,
    );
    const storedMarks = getReviewedFiles(id);

    // The diffs that the marks below are checked against, and those of the
    // commits whose messages are marked, which decide whether a commit counts
    // as reviewed: read here several at once, into the cache that
    // isMarkCurrent and commitFilePaths read.
    if (repoAvailable) {
      const commitShas = new Set([...commits, ...previewCommits].map((c) => c.sha));
      await prefetchFileChanges(pr.repo_path, pr.base_commit, pr.head_commit, [
        ...storedMarks.filter((r) => isPatchHash(r.content_hash)).map((r) => r.commit_sha),
        ...storedMessageMarks.map((r) => r.commit_sha).filter((sha) => commitShas.has(sha)),
      ]);
    }

    // A mark's `current` flag says whether the file's changes still match
    // the ones it was made on - see lib/reviewed-marks.ts. Without the repo
    // (repoAvailable false), there's no way to recompute this, so marks are
    // passed through trusted as-is rather than guessed at.
    const storedReviewedFiles: FileMark[] = storedMarks.map((r) => ({
      file_path: r.file_path,
      commit_sha: r.commit_sha,
      marked_at: r.marked_at,
      current: repoAvailable
        ? isMarkCurrent(pr.repo_path, pr.base_commit, pr.head_commit, r)
        : true,
    }));

    // The same content-addressed staleness check, for commit messages: the
    // mark holds a hash of the message text, so a reword drops it while a
    // rebase that only re-SHA'd the commit keeps it.
    const storedReviewedMessages: MessageMark[] = storedMessageMarks.map((r, i) => ({
      commit_sha: r.commit_sha,
      marked_at: r.marked_at,
      current: repoAvailable ? messageHashes[i] === r.content_hash : true,
    }));

    // Marks on the preview's commits and on the PR commits they fold together
    // cover each other (see lib/reviewed-cascade.ts), so the derived ones are
    // served alongside the stored ones, tagged with `via`.
    const groups =
      repoAvailable && (storedReviewedFiles.length > 0 || storedReviewedMessages.length > 0)
        ? cascadeGroups(pr.repo_path, pr.base_commit, pr.head_commit, commits)
        : [];
    const derived = deriveReviewedMarks(
      groups,
      storedReviewedFiles,
      storedReviewedMessages,
      (sha) => commitFilePaths(pr.repo_path, sha),
    );
    const cascadedFiles = [...storedReviewedFiles, ...derived.files];

    // The changes marked reviewed in each file shown (see
    // lib/reviewed-changes.ts). A file with every change reviewed counts as
    // reviewed, like a marked one.
    // The commit the page treats as shown: the one asked for, or a PR's only
    // commit, whose diff is the PR's.
    const scope = commitParam || (viewableCommits.length === 1 ? viewableCommits[0].sha : null);
    const markedPaths = new Set(
      cascadedFiles.filter((r) => r.commit_sha === scope && r.current).map((r) => r.file_path),
    );
    const changeRows = getReviewedChanges(id);
    const changeKeys = reviewedChangeKeys(changeRows, storedMarks);
    // Counted on the full diff, and with whitespace hidden, mapped onto the
    // diff shown (see shownReviewedChangeIndexes).
    const fullReviewedChanges = reviewedChangeIndexes(sections, changeKeys, markedPaths);
    const reviewedChanges = shown
      ? shownReviewedChangeIndexes(sections, shownSections, fullReviewedChanges)
      : fullReviewedChanges;
    const changeMarks: FileMark[] = sections.flatMap(({ info, hunkLines }) => {
      const count = diffChanges(hunkLines).length;
      if (markedPaths.has(info.path) || count === 0) return [];
      if (fullReviewedChanges[info.path]?.length !== count) return [];
      // When the last of its changes was marked.
      const markedAt = [...changeRows, ...storedMarks]
        .filter((r) => r.file_path === info.path)
        .map((r) => r.marked_at)
        .sort()
        .at(-1);
      return [
        {
          file_path: info.path,
          commit_sha: scope,
          marked_at: markedAt ?? '',
          current: true,
          via: ReviewedVia.Changes,
        },
      ];
    });
    const reviewedFiles = [...cascadedFiles, ...changeMarks];
    const reviewedMessages = [...storedReviewedMessages, ...derived.messages];

    // A commit is "reviewed" (shown green in the commit selector) once both
    // halves of it have current marks: its message, and every file its own
    // diff touches. That's the bar CommitMessagePanel's "mark commit
    // reviewed" button clears in one shot, but it's equally true of a commit
    // signed off a piece at a time. The message mark is the cheap gate here -
    // a commit without one can't qualify however its files are marked, so
    // most commits in a fresh PR cost no getCommitDiff call at all. A file
    // whose every change in the commit is marked reviewed counts as marked,
    // also when the diff shown is another commit's or the whole PR's.
    const candidateCommitShas = reviewedMessages.filter((r) => r.current).map((r) => r.commit_sha);
    const reviewedCommits = repoAvailable
      ? candidateCommitShas.filter((sha) => {
          if (
            !commits.some((c) => c.sha === sha) &&
            !previewCommits.some((c) => c.sha === sha) &&
            !groups.some((g) => g.sha === sha)
          ) {
            return false;
          }
          // A commit touching no files (an empty commit) is fully reviewed
          // once its message is - there is nothing else to look at.
          return commitFilePaths(pr.repo_path, sha).every(
            (path) =>
              reviewedFiles.some(
                (r) => r.file_path === path && r.commit_sha === sha && r.current,
              ) || allChangesReviewed(pr, path, sha, changeKeys.get(path)),
          );
        })
      : [];

    // The stack this PR is part of, if any. Staleness needs git, so without
    // the repo every entry reads as up to date. Each entry's push status is
    // left out: the page requests it from GET /api/prs/[id]/git-status.
    const stack = getStack(pr, { checkStale: repoAvailable, push: false });
    const adjacentPRs = stack && getAdjacentPRs(stack, pr.uuid, repoAvailable);

    // The PRs, comments and replies whose ids appear in the description,
    // comments and replies, and the rewritten commits whose SHAs appear there,
    // for the page to link them.
    const prose = [
      pr.description,
      ...comments.flatMap(({ comment, replies }) => [
        comment.content,
        ...replies.map((r) => r.content),
      ]),
    ];
    const currentShas = new Set(commits.map((c) => c.sha));
    const linkedRefs = {
      ...getLinkedRefs(idCandidates(prose)),
      relocatedCommits: resolveRelocatedCommits(
        id,
        shaCandidates(prose).filter((sha) => !commits.some((c) => c.sha.startsWith(sha))),
        currentShas,
      ),
    };

    return NextResponse.json({
      pr: toPublicPR(pr),
      version,
      diff: shown ? shown.diff : diff,
      files,
      whitespaceHidden,
      whitespaceOnlyPaths: shown?.whitespaceOnlyPaths ?? [],
      comments,
      commits,
      reviewedFiles,
      reviewedMessages,
      reviewedChanges,
      reviewedCommits,
      repoAvailable,
      autosquash,
      previewCommits,
      stack,
      adjacentPRs,
      linkedRefs,
      githubRepo: repoAvailable ? getGitHubRepo(pr.repo_path) : null,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// PATCH /api/prs/[id] - Update PR (status, description)
export async function PATCH(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const body = await req.json();

    const pr = getPRByUuid(id);
    if (!pr) {
      return NextResponse.json({ error: 'PR not found' }, { status: 404 });
    }

    let messages: string[] = [];
    let branchKept: string | null = null;
    if (body.status !== undefined) {
      const validStatuses = Object.values(PullRequestStatus) as string[];
      if (!validStatuses.includes(body.status)) {
        return NextResponse.json({ error: `Invalid status: ${body.status}` }, { status: 400 });
      }
      // A merged PR is terminal - its branch has landed, so there is nothing
      // to reopen it into.
      if (pr.status === PullRequestStatus.Merged) {
        return NextResponse.json(
          { error: 'Cannot change the status of a merged PR' },
          { status: 409 },
        );
      }
      // Closing - as merged or not - goes through closePR, which moves the
      // PRs stacked on this one. Nothing here merges a branch: merged only
      // records that it landed elsewhere.
      if (
        (body.status === PullRequestStatus.Closed || body.status === PullRequestStatus.Merged) &&
        isOpenStatus(pr.status)
      ) {
        try {
          ({ messages, branchKept } = closePR(
            pr,
            body.status === PullRequestStatus.Merged,
            body.deleteBranch === true,
          ));
        } catch (error: unknown) {
          if (error instanceof ClosePRError) {
            return NextResponse.json({ error: error.message }, { status: error.status });
          }
          throw error;
        }
      } else {
        updatePRStatus(id, body.status);
      }
    }

    // Editable in every status, merged included: it's prose about the PR,
    // not part of its history.
    if (body.description !== undefined) {
      if (typeof body.description !== 'string') {
        return NextResponse.json({ error: 'description must be a string' }, { status: 400 });
      }
      updatePRDescription(id, body.description);
    }

    const updatedPR = getPRByUuid(id);
    return NextResponse.json({
      pr: updatedPR ? toPublicPR(updatedPR) : updatedPR,
      messages,
      branchKept,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// DELETE /api/prs/[id] - Permanently remove a PR and all its review data
// (web-UI equivalent of the CLI's `delete`). Allowed in any status, including
// merged: unlike PATCH, this isn't a state transition, it's discarding the
// record. Runs no git at all, so a PR whose repo path is gone can still be
// removed - see the GET handler's repoAvailable.
export async function DELETE(_req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;

    const pr = getPRByUuid(id);
    if (!pr) {
      return NextResponse.json({ error: 'PR not found' }, { status: 404 });
    }

    deletePR(id);
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
