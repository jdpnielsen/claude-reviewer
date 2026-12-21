'use client';

import { Alert } from '@mantine/core';
import { AlertCircle } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryState } from 'nuqs';
import { useState, useEffect, useMemo, useRef, use } from 'react';

import { useCommentDraft } from '@/app/prs/[id]/hooks/useCommentDraft';
import { useCommentThreadActions } from '@/app/prs/[id]/hooks/useCommentThreadActions';
import { useContextLines } from '@/app/prs/[id]/hooks/useContextLines';
import { useFileExpansion } from '@/app/prs/[id]/hooks/useFileExpansion';
import { useHeightVariable } from '@/app/prs/[id]/hooks/useHeightVariable';
import { useReviewKeyboard } from '@/app/prs/[id]/hooks/useReviewKeyboard';
import { useStackKeyboard } from '@/app/prs/[id]/hooks/useStackKeyboard';
import { prCommands } from '@/app/prs/[id]/pr-commands';
import {
  useAddCommentMutation,
  useDeletePRMutation,
  usePRCommentsPollQuery,
  useSetChangeReviewedMutation,
  usePendingReviewedChanges,
  usePendingReviewedMarks,
  usePrefetchAdjacentPRs,
  usePRQuery,
  useSetPRStatusMutation,
  useSetReviewedMutation,
  useSubmitReviewMutation,
  useSyncPRMutation,
  useUpdatePRDescriptionMutation,
} from '@/app/prs/[id]/queries';
import { makeRefResolver } from '@/app/prs/[id]/ref-resolver';
import type { Comment, CommentWithReplies, PRData } from '@/app/prs/[id]/types';
import {
  applyPendingMarks,
  commentAnchorId,
  commentUuidFromHash,
  findReviewedMark,
  commitNeighbours,
  findReviewedMessageMark,
  prTabHref,
  shouldCollapseByDefault,
} from '@/app/prs/[id]/utils';
import { CommentThreadContext } from '@/components/pr/comments/CommentThreadContext';
import { TargetedCommentContext } from '@/components/pr/comments/TargetedCommentContext';
import ConversationTab from '@/components/pr/conversation/ConversationTab';
import AutosquashNotice, { autosquashTooltip } from '@/components/pr/files/AutosquashNotice';
import CommitMessagePanel from '@/components/pr/files/CommitMessagePanel';
import FileDiffCard from '@/components/pr/files/FileDiffCard';
import FilesToolbar from '@/components/pr/files/FilesToolbar';
import PRSidebar from '@/components/pr/files/PRSidebar';
import PRHeader from '@/components/pr/header/PRHeader';
import PRTabs, { type PRViewTab } from '@/components/pr/header/PRTabs';
import RepoGoneNotice from '@/components/pr/header/RepoGoneNotice';
import StackNavigator from '@/components/pr/header/StackNavigator';
import PRPageSkeleton from '@/components/pr/PRPageSkeleton';
import ReviewPanel from '@/components/pr/ReviewPanel';
import { RefLinksContext } from '@/components/shared/markdown/RefLinksContext';
import { ApiError, buildQuery } from '@/lib/api-client';
import { isFixupishSubject } from '@/lib/autosquash';
import { useRegisterCommands } from '@/lib/commands';
import { confirm } from '@/lib/confirm';
import {
  ChangeType,
  CommentTargetType,
  PullRequestStatus,
  ReviewAction,
  ReviewedTarget,
  ReviewedVia,
} from '@/lib/enum';
import { useFetchProgress } from '@/lib/fetch-progress';
import { useHideResolvedComments } from '@/lib/hide-resolved-comments';
import { useHideWhitespace } from '@/lib/hide-whitespace';
import type { AdjacentPR } from '@/lib/stack';

export default function PRPage({ params }: { params: Promise<{ id: string; tab?: string[] }> }) {
  const { id, tab } = use(params);
  const activeTab: PRViewTab =
    tab?.[0] === 'conversation' ? 'conversation' : tab?.[0] === 'stack' ? 'stack' : 'files';
  const router = useRouter();
  const [selectedCommit, setSelectedCommit] = useQueryState('commit');
  // 'autosquash' while previewing the branch as `rebase -i --autosquash`
  // would leave it - see the autosquash field on PRData.
  const [view, setView] = useQueryState('view');
  const autosquashOn = view === 'autosquash';
  const [reviewSummary, setReviewSummary] = useState('');
  const [previewMode, setPreviewMode] = useState<Set<string>>(new Set());
  // Track collapsed folders in sidebar
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  // Set by jumpToComment so the scroll can happen once the Files tab has
  // actually mounted - see the effect below.
  const [pendingScrollTarget, setPendingScrollTarget] = useState<Comment | null>(null);
  const tabbarRef = useHeightVariable('--pr-tabbar-height');
  // The thread the last "View in Files" link pointed at - highlighted and
  // opened wherever it renders (see TargetedCommentContext).
  const [targetedCommentUuid, setTargetedCommentUuid] = useState<string | null>(null);
  const [hideResolvedComments] = useHideResolvedComments();
  const [hideWhitespace, setHideWhitespace] = useHideWhitespace();
  // Whether the Files tab includes a thread. With the "Hide resolved
  // comments" setting on, it leaves out resolved threads, except the one a
  // "View in Files" link points at.
  const isShownInFiles = (item: CommentWithReplies) =>
    !hideResolvedComments || !item.comment.resolved || item.comment.uuid === targetedCommentUuid;
  // Set when a `?commit=` link turned out to be stale (rebase/amend/force-push
  // rewrote it) and couldn't be redirected to where it ended up - see the
  // effect below.
  const [commitNotice, setCommitNotice] = useState<string | null>(null);

  // Switching `selectedCommit` changes this query's key; `keepPreviousData`
  // keeps the sidebar/diff pane mounted with the previous commit's data
  // (isFetching: true) instead of unmounting while the new one loads - this
  // is what the old manual latestRequestRef race-guard used to do by hand.
  const prQuery = usePRQuery(id, selectedCommit, view, hideWhitespace);
  // Deliberately a separate, always-polled query - see queries.ts for why.
  const commentsQuery = usePRCommentsPollQuery(id);
  useFetchProgress(prQuery.isFetching);

  const addCommentMutation = useAddCommentMutation(id);
  const submitReviewMutation = useSubmitReviewMutation(id);
  const setPRStatusMutation = useSetPRStatusMutation(id);
  const updateDescriptionMutation = useUpdatePRDescriptionMutation(id);
  const syncPRMutation = useSyncPRMutation(id);
  const deletePRMutation = useDeletePRMutation(id);
  const setReviewedMutation = useSetReviewedMutation(id);
  const pendingReviewedMarks = usePendingReviewedMarks(id);
  const setChangeReviewedMutation = useSetChangeReviewedMutation(id);
  const pendingReviewedChanges = usePendingReviewedChanges(id);

  // The data the queries loaded, before the pending marks are applied (see
  // `data` below).
  const loaded: PRData | undefined = prQuery.data && {
    ...prQuery.data,
    comments: commentsQuery.data?.comments ?? prQuery.data.comments,
    commits: commentsQuery.data?.commits ?? prQuery.data.commits,
    // The marks that reviewed changes make are for the diff on screen, which
    // the polled query (always the whole PR) doesn't load - see
    // reviewedChanges.
    reviewedFiles: [
      ...(commentsQuery.data?.reviewedFiles ?? prQuery.data.reviewedFiles).filter(
        (m) => m.via !== ReviewedVia.Changes,
      ),
      ...prQuery.data.reviewedFiles.filter((m) => m.via === ReviewedVia.Changes),
    ],
    reviewedMessages: commentsQuery.data?.reviewedMessages ?? prQuery.data.reviewedMessages,
    reviewedCommits: commentsQuery.data?.reviewedCommits ?? prQuery.data.reviewedCommits,
    previewCommits: commentsQuery.data?.previewCommits ?? prQuery.data.previewCommits,
    // Polled too, so a status change of a PR in the stack shows up here.
    stack: commentsQuery.data ? commentsQuery.data.stack : prQuery.data.stack,
    // The description is polled too, so a CLI `update --description` (or an
    // edit from another tab) shows up without a reload.
    pr: {
      ...prQuery.data.pr,
      status: commentsQuery.data?.pr.status ?? prQuery.data.pr.status,
      description: commentsQuery.data?.pr.description ?? prQuery.data.pr.description,
    },
  };

  // Links the references in the description, comments and replies (see
  // makeRefResolver), from the polled query, which has the latest of them.
  const refData = commentsQuery.data ?? prQuery.data;
  const resolveRef = useMemo(
    () =>
      refData &&
      makeRefResolver({
        prId: id,
        commits: refData.commits,
        linkedRefs: refData.linkedRefs,
        githubRepo: refData.githubRepo,
      }),
    [id, refData],
  );

  // What the commit selector steps through: the PR's own commits, or the
  // squashed ones while the autosquash preview is on. `data.commits` itself
  // stays the PR's own either way. Comments and reviewed marks can be keyed
  // to either, so the tags naming their commit look in both.
  const autosquash = autosquashOn ? (prQuery.data?.autosquash ?? null) : null;
  const squashed = autosquash?.error === null ? autosquash : null;
  const displayCommits = squashed ? squashed.commits : (loaded?.commits ?? []);
  const labelCommits = [
    ...(loaded?.commits ?? []),
    ...(squashed?.commits ?? []),
    ...(loaded?.previewCommits ?? []),
  ];
  const hasFixupCommits = !!loaded?.commits.some((c) => isFixupishSubject(c.message));

  // A PR with exactly one commit has no real "cumulative diff (all commits)"
  // view distinct from that commit's own diff - getLatestDiff(base..head) and
  // getCommitDiff(commit) return identical content in that case. So the Files
  // tab treats this commit as implicitly selected even when selectedCommit is
  // still null (the default, unpicked state): the commit message panel shows,
  // and comments are matched as if commit_sha null and this commit's sha were
  // the same value (see normalizeCommitSha below) - which also keeps any
  // comment added before this PR happened to be the only commit (commit_sha
  // null) visible inline instead of orphaned.
  const soleCommit = displayCommits.length === 1 ? displayCommits[0] : null;
  const displayedCommitSha = selectedCommit ?? soleCommit?.sha ?? null;

  // The marks still being saved show at once, rather than when the polled
  // query loads them.
  const data: PRData | undefined = loaded && {
    ...loaded,
    ...applyPendingMarks(
      loaded,
      pendingReviewedMarks,
      displayedCommitSha,
      new Date().toISOString(),
    ),
  };
  usePrefetchAdjacentPRs(prQuery.data?.adjacentPRs, displayedCommitSha === null, hideWhitespace);
  const displayedSquashed = squashed?.commits.find((c) => c.sha === displayedCommitSha);
  const normalizeCommitSha = (sha: string | null) =>
    soleCommit && sha === null ? soleCommit.sha : sha;

  const draft = useCommentDraft();
  const contextLines = useContextLines(id, displayedCommitSha);
  const threadActions = useCommentThreadActions(id, labelCommits);
  // A file with comments is always shown expanded, so reviewers never miss
  // existing discussion - unless the user has explicitly collapsed it, which
  // always wins (see useFileExpansion). Absent either of those, this is the
  // same per-file default the data-load effect below seeds the expansion
  // with. Computing it here too (rather than relying solely on that effect)
  // matters on the very first render after data arrives: effects run after
  // paint, and without this fallback every file would flash "collapsed" for
  // a frame before the effect catches up.
  const expansion = useFileExpansion((filePath) => {
    if (getFileComments(filePath).length > 0) return true;
    if (getCommitSpecificFileComments(filePath).length > 0) return true;
    const file = data?.files.find((f) => f.path === filePath);
    if (!file) return false;
    return (
      file.changeType !== ChangeType.Deleted &&
      !shouldCollapseByDefault(file, isFileReviewed(filePath))
    );
  });

  // A `?commit=<sha>` link goes stale the moment a rebase/amend/force-push
  // changes that commit's SHA - the API 400s with 'Unknown commit for this
  // PR' rather than erroring the whole page. Detected here (not just inside
  // the effect below) so the render-gate further down can treat it as a
  // loading state rather than flashing the dead-end error screen for a tick
  // before the redirect below takes effect.
  const unknownCommitError =
    prQuery.error instanceof ApiError && prQuery.error.status === 400
      ? (prQuery.error.data as
          | { relocatedTo?: string | null; inAutosquashPreview?: boolean }
          | undefined)
      : undefined;
  const isUnknownCommitError = Boolean(unknownCommitError && 'relocatedTo' in unknownCommitError);

  // If relocateComments() has ever recorded where that SHA ended up, jump
  // straight there (URL self-heals, no error ever shown); otherwise fall
  // back to the cumulative view with a dismissible notice instead.
  useEffect(() => {
    if (!isUnknownCommitError) return;
    if (unknownCommitError?.relocatedTo) {
      setSelectedCommit(unknownCommitError.relocatedTo);
    } else if (unknownCommitError?.inAutosquashPreview) {
      // A link to a comment made in the autosquash preview.
      setView('autosquash');
    } else {
      setCommitNotice(
        autosquashOn
          ? "This commit isn't in the autosquash preview - showing all commits instead."
          : 'This commit is no longer part of the PR - showing the latest diff instead.',
      );
      setSelectedCommit(null);
    }
    // Only re-run when a new failed fetch produces a new error object, not
    // on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prQuery.error]);

  // The preview is built from the commits the branch had when it was
  // fetched; once polling sees the branch move on, rebuild it rather than
  // keep showing a squash of commits that are gone.
  const squashedSourceShas = squashed?.sourceShas.join(',');
  const polledShas = commentsQuery.data?.commits.map((c) => c.sha).join(',');
  useEffect(() => {
    if (squashedSourceShas && polledShas && squashedSourceShas !== polledShas) {
      prQuery.refetch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [squashedSourceShas, polledShas]);

  // Expand every file by default so reviewers see the whole change without
  // extra clicks, except: deleted files (their whole content is just the
  // removed lines, rarely worth reading in full), and files shouldCollapseByDefault
  // flags as noisy lockfiles or large enough to hit the per-file render cap
  // (see utils.ts). A file with comments is always expanded regardless (see
  // useFileExpansion above), so a deleted/noisy/huge file that has review discussion
  // still opens. Re-runs whenever a genuinely new file list arrives (initial
  // load, or switching commits) - `prQuery.data` keeps its previous reference
  // while a refetch is in flight (`keepPreviousData`), so this doesn't fire on
  // every render, only on an actual new response. Manual collapses are reset
  // here too, since a new file list means a fresh view.
  useEffect(() => {
    if (!prQuery.data) return;
    const files = prQuery.data.files;
    const soleCommitSha = prQuery.data.commits.length === 1 ? prQuery.data.commits[0].sha : null;
    const effectiveCommitSha = selectedCommit ?? soleCommitSha;
    const defaultOpen = files.filter(
      (f) =>
        f.changeType !== ChangeType.Deleted &&
        !shouldCollapseByDefault(
          f,
          !!findReviewedMark(prQuery.data!.reviewedFiles, f.path, effectiveCommitSha),
        ),
    );
    expansion.reset(defaultOpen.map((f) => f.path));
    // Only re-run when the file list itself changes identity, not on every
    // render - see comment above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prQuery.data]);

  const togglePreview = (path: string) => {
    const newPreview = new Set(previewMode);
    if (newPreview.has(path)) {
      newPreview.delete(path);
    } else {
      newPreview.add(path);
    }
    setPreviewMode(newPreview);
  };

  const selectCommit = (sha: string | null) => {
    setSelectedCommit(sha);
  };

  // Keeps the same change on screen either way: turning the preview on
  // lets the API redirect a folded commit to the squashed one built from it
  // (see relocatedTo in the GET route); turning it off goes back to the PR
  // commit a squashed one was built from.
  const toggleAutosquash = () => {
    if (autosquashOn) {
      const squashedCommit = squashed?.commits.find((c) => c.sha === selectedCommit);
      if (squashedCommit) setSelectedCommit(squashedCommit.originalSha);
      setView(null);
    } else {
      setView('autosquash');
    }
  };

  const expandAll = () => {
    if (data) expansion.expandAll(data.files.map((f) => f.path));
  };

  const collapseAll = () => {
    if (data) expansion.collapseAll(data.files.map((f) => f.path));
  };

  // Scrolls the page so `element`'s top is 20px below the sticky .pr-tabbar.
  const scrollIntoMain = (element: Element | null) => {
    if (!element) return;
    const tabbarHeight = document.querySelector('.pr-tabbar')?.getBoundingClientRect().height ?? 0;
    window.scrollTo({
      top: window.scrollY + element.getBoundingClientRect().top - tabbarHeight - 20,
      behavior: 'instant',
    });
  };

  const diffCardId = (path: string) => `file-${path.replace(/[^a-zA-Z0-9]/g, '-')}`;

  const scrollToDiff = (path: string) => {
    scrollIntoMain(document.getElementById(diffCardId(path)));
  };

  // After `current` is marked reviewed (and so collapsed): bring the next
  // card's top into view, so the reviewer carries on from its start instead
  // of landing part-way down it (or wherever the collapse left them). The
  // last card scrolls itself back into view instead. Waits a frame for the
  // collapse to render; cards that aren't rendered are skipped.
  const scrollToNextCard = (selector: string, current: Element | null) => {
    requestAnimationFrame(() => {
      const cards = [...document.querySelectorAll(selector)].filter(
        (el) => el === current || el.getClientRects().length > 0,
      );
      const index = current ? cards.indexOf(current) : -1;
      scrollIntoMain(cards[index + 1] ?? current);
    });
  };

  // Run when a "View in Files" link (see CommentLink) is followed in this
  // tab; the link itself does the navigating, to the commit the comment was
  // made against. Force-expands the comment's file (explicit override, same
  // as expanding it by hand) and defers the scroll until that commit's
  // diff has finished loading.
  const jumpToComment = (comment: Comment) => {
    if (comment.target_type === CommentTargetType.Line) {
      expansion.expand(comment.file_path);
    }
    setTargetedCommentUuid(comment.uuid);
    setPendingScrollTarget(comment);
  };

  // The same jump for a link that loaded this page fresh - a new tab, a
  // reload, a pasted URL - once the comment it names has loaded.
  const handledCommentHash = useRef(false);
  useEffect(() => {
    if (!data || handledCommentHash.current) return;
    handledCommentHash.current = true;
    const uuid = commentUuidFromHash(window.location.hash);
    const item = uuid ? data.comments.find((c) => c.comment.uuid === uuid) : undefined;
    if (item) jumpToComment(item.comment);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  useEffect(() => {
    // Wait for a commit switch triggered by the link to actually land -
    // otherwise this can fire while the previous commit's files are still
    // rendered (keepPreviousData) and scroll to nothing, or the wrong file.
    if (activeTab !== 'files' || !pendingScrollTarget || prQuery.isFetching) return;
    // Falls back to the file when the thread isn't on screen, e.g. a large
    // file whose comment sits past the lines shown by default.
    const thread = document.getElementById(commentAnchorId(pendingScrollTarget.uuid));
    if (thread) {
      scrollIntoMain(thread);
    } else {
      scrollToDiff(pendingScrollTarget.file_path);
    }
    setPendingScrollTarget(null);
    // Only re-run when the tab, pending target, or fetch state changes -
    // the scroll reads the DOM directly and isn't itself reactive state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, pendingScrollTarget, prQuery.isFetching]);

  // Switching commits changes which diff/commit message is even on screen -
  // an in-progress draft no longer refers to anything visible, and
  // submitting it would attach it to the wrong commit_sha.
  useEffect(() => {
    draft.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCommit]);

  const addComment = () => {
    const { commentingAt, newComment, resolutionMode } = draft;
    if (!commentingAt || !newComment.trim() || !data) return;
    addCommentMutation.mutate({
      filePath: commentingAt.file,
      lineNumber: commentingAt.startLine,
      endLineNumber: commentingAt.endLine,
      lineType: commentingAt.lineType,
      commitSha: selectedCommit,
      content: newComment,
      pairedLineNumber: commentingAt.pairedStartLine,
      pairedEndLineNumber: commentingAt.pairedEndLine,
      resolutionMode,
    });
    draft.reset();
  };

  const addCommitMessageComment = () => {
    if (!displayedCommitSha || !draft.newComment.trim() || !data) return;
    addCommentMutation.mutate({
      targetType: CommentTargetType.CommitMessage,
      commitSha: displayedCommitSha,
      content: draft.newComment,
      resolutionMode: draft.resolutionMode,
    });
    draft.reset();
  };

  const submitReview = (
    action: typeof ReviewAction.Approve | typeof ReviewAction.RequestChanges,
  ) => {
    // Cleared before the request completes, like the status and summary
    // comment the mutation shows; put back if the review fails.
    const summary = reviewSummary;
    setReviewSummary('');
    submitReviewMutation.mutate({ action, summary }, { onError: () => setReviewSummary(summary) });
  };

  // Get comments for a specific file
  const getFileComments = (filePath: string) => {
    if (!data) return [];
    return data.comments.filter(
      (c) =>
        c.comment.target_type === CommentTargetType.Line &&
        c.comment.file_path === filePath &&
        normalizeCommitSha(c.comment.commit_sha) === normalizeCommitSha(selectedCommit) &&
        isShownInFiles(c),
    );
  };

  // Get comments made on a specific commit's message (never cumulative -
  // a commit message comment always has a commit_sha).
  const getCommitMessageComments = (commitSha: string) => {
    if (!data) return [];
    return data.comments.filter(
      (c) =>
        c.comment.target_type === CommentTargetType.CommitMessage &&
        c.comment.commit_sha === commitSha &&
        isShownInFiles(c),
    );
  };

  // Per-commit line comments for a file, visible only from the cumulative
  // ("All commits") view. getFileComments matches commit_sha === selectedCommit
  // exactly, so a comment made against one specific commit's diff never shows
  // up there at all - a line number from that commit's diff has no reliable
  // meaning in the cumulative diff, so these render as their own
  // commit-tagged list in FileDiffCard rather than inline at a (possibly
  // wrong) line. Empty once a specific commit is selected: every comment
  // relevant to that view already comes back from getFileComments. Also
  // empty for a one-commit PR - there, normalizeCommitSha already folds every
  // comment into getFileComments's inline view, so surfacing them again here
  // would just duplicate them.
  const getCommitSpecificFileComments = (filePath: string) => {
    if (!data || selectedCommit !== null || soleCommit) return [];
    return data.comments.filter(
      (c) =>
        c.comment.target_type === CommentTargetType.Line &&
        c.comment.file_path === filePath &&
        c.comment.commit_sha !== null &&
        isShownInFiles(c),
    );
  };

  // Whether `filePath` has a current (non-stale) reviewed mark in the
  // context the Files tab is showing right now - the cumulative diff, or one
  // specific commit's own diff (including a one-commit PR's implicit
  // selection - see displayedCommitSha above).
  const isFileReviewed = (filePath: string): boolean =>
    !!data && !!findReviewedMark(data.reviewedFiles, filePath, displayedCommitSha);

  const toggleFileReviewed = (filePath: string) => {
    const params = {
      target: ReviewedTarget.File,
      filePath,
      commitSha: displayedCommitSha,
    } as const;
    if (isFileReviewed(filePath)) {
      setReviewedMutation.mutate({ ...params, reviewed: false });
    } else {
      setReviewedMutation.mutate({ ...params, reviewed: true });
      // Collapse right away instead of waiting for the next load/refetch to
      // pick up the new mark (see the data-load effect above) - the reviewer
      // just said they're done with this file, so there's no reason to make
      // them wait or collapse it themselves.
      if (expansion.isExpanded(filePath)) expansion.toggle(filePath);
      scrollToNextCard('.file-diff', document.getElementById(diffCardId(filePath)));
    }
  };

  // Whether the *currently displayed* commit's message has a current mark of
  // its own - which says nothing about the files that commit touches, and
  // vice versa. Reviewing the wording and reviewing the change are separate
  // jobs, often finished at different times.
  const isDisplayedMessageReviewed = (): boolean =>
    !!data && !!findReviewedMessageMark(data.reviewedMessages, displayedCommitSha);

  const toggleDisplayedMessageReviewed = () => {
    if (!displayedCommitSha) return;
    setReviewedMutation.mutate({
      target: ReviewedTarget.Message,
      commitSha: displayedCommitSha,
      reviewed: !isDisplayedMessageReviewed(),
    });
  };

  // Commits the review has started on - a current mark of their own (a file
  // or the message), or a comment on them - that aren't reviewedCommits yet:
  // amber in the commit selector.
  const partiallyReviewedCommits = data
    ? [
        ...new Set(
          [
            ...[...data.reviewedFiles, ...data.reviewedMessages].filter((m) => m.current),
            ...data.comments.map((c) => c.comment),
          ]
            .map((m) => m.commit_sha)
            .filter((sha): sha is string => sha !== null),
        ),
      ].filter((sha) => !data.reviewedCommits.includes(sha))
    : [];

  // Whether the *currently displayed* commit is reviewed in full - message
  // marked and every file its own diff touches marked - i.e. the
  // tab bar's "mark commit reviewed" button was used, or every
  // piece of it was signed off one at a time. Delegates to the
  // server-computed reviewedCommits (see the GET /api/prs/[id] route) rather
  // than re-deriving it from data.files, so the commit selector's per-commit
  // badges and this tab-bar button always agree.
  const isDisplayedCommitReviewed = (): boolean =>
    !!data && !!displayedCommitSha && data.reviewedCommits.includes(displayedCommitSha);

  const toggleDisplayedCommitReviewed = () => {
    if (!displayedCommitSha || !data) return;
    const reviewed = !isDisplayedCommitReviewed();
    setReviewedMutation.mutate({
      target: ReviewedTarget.Commit,
      commitSha: displayedCommitSha,
      filePaths: data.files.map((f) => f.path),
      reviewed,
    });
    if (reviewed) {
      // Same immediate-collapse feedback as toggleFileReviewed, for every
      // file this commit touches at once.
      for (const file of data.files) {
        if (expansion.isExpanded(file.path)) expansion.toggle(file.path);
      }
    }
  };

  // The adjacent PRs in the stack, on the same tab, for the commit
  // selector's buttons past either end of the commits, the "," and "." keys
  // and the command palette. They open the commit getAdjacentPRs picked, or
  // from the "All commits" view, the adjacent PRs' "All commits" views too.
  const stackLink = (adjacent: AdjacentPR | null | undefined) =>
    adjacent && {
      title: adjacent.title,
      href: prTabHref(
        adjacent.uuid,
        activeTab,
        displayedCommitSha === null ? null : adjacent.commit,
      ),
    };
  const previousPR = stackLink(data?.adjacentPRs?.previous);
  const nextPR = stackLink(data?.adjacentPRs?.next);
  useStackKeyboard(previousPR, nextPR, router.push);

  // The commits on either side for the "u" and "i" keys, or past either end,
  // the adjacent PRs, as the commit selector's buttons step.
  const neighbours = commitNeighbours(displayCommits, selectedCommit);
  const commitStep = (
    commit: { sha: string } | null,
    adjacent: { href: string } | null | undefined,
  ) =>
    commit ? () => selectCommit(commit.sha) : adjacent ? () => router.push(adjacent.href) : null;
  const previousCommit = commitStep(neighbours.previous, previousPR);
  const nextCommit = commitStep(neighbours.next, nextPR);

  const keyboard = useReviewKeyboard({
    enabled: activeTab === 'files' && !!data,
    files: data?.files.map((f) => f.path) ?? [],
    cardId: diffCardId,
    scrollToCard: scrollToDiff,
    toggleFile: expansion.toggle,
    isFileReviewed,
    toggleFileReviewed,
    previousCommit,
    nextCommit,
    toggleCommitReviewed: displayedCommitSha ? toggleDisplayedCommitReviewed : null,
    toggleMessageReviewed: displayedCommitSha ? toggleDisplayedMessageReviewed : null,
  });

  useRegisterCommands(
    'pr',
    data
      ? prCommands({
          id,
          data,
          activeTab,
          view,
          displayCommits,
          selectedCommit,
          displayedCommitSha,
          isCommitReviewed: isDisplayedCommitReviewed(),
          isMessageReviewed: isDisplayedMessageReviewed(),
          previousCommit,
          nextCommit,
          previousPR,
          nextPR,
          autosquash:
            data.repoAvailable && (hasFixupCommits || autosquashOn)
              ? { on: autosquashOn, toggle: toggleAutosquash }
              : null,
          hideWhitespace: data.repoAvailable
            ? { on: hideWhitespace, toggle: () => setHideWhitespace(!hideWhitespace) }
            : null,
          keyboard,
          navigate: (href) => router.push(href),
          selectCommit,
          toggleCommitReviewed: toggleDisplayedCommitReviewed,
          toggleMessageReviewed: toggleDisplayedMessageReviewed,
          expandAll,
          collapseAll,
          sync: () => syncPRMutation.mutate(),
        })
      : [],
  );

  if (prQuery.isPending || isUnknownCommitError) {
    return <PRPageSkeleton withSidebar={activeTab === 'files'} />;
  }

  if (prQuery.error || !data) {
    return (
      <main className="container">
        <Alert color="red" icon={<AlertCircle size={16} />} my="md">
          {prQuery.error?.message || 'PR not found'}
        </Alert>
        <Link href="/">Back to list</Link>
      </main>
    );
  }

  const { pr, diff, files, comments } = data;

  // `merged` records that the branch landed elsewhere (e.g. on GitHub) -
  // nothing here merges it. The PRs stacked directly on this one move to its
  // base branch either way; see lib/close-pr.ts.
  const closePR = async (merged: boolean, deleteBranch: boolean) => {
    const stacked = (data.stack ?? []).filter((e) => e.base_ref === pr.head_ref).length;
    const stackNote =
      stacked === 0
        ? ''
        : ` ${stacked === 1 ? 'The PR' : `The ${stacked} PRs`} stacked on it will be ` +
          (merged ? `rebased onto ${pr.base_ref}.` : `retargeted at ${pr.base_ref}.`);
    const question = merged
      ? `Close PR "${pr.title}" as merged?`
      : `Close PR "${pr.title}" without merging?`;
    const branchNote = deleteBranch ? ` Its branch ${pr.head_ref} will be deleted.` : '';
    const confirmed = await confirm(question + stackNote + branchNote, { danger: !merged });
    if (confirmed) {
      setPRStatusMutation.mutate({
        status: merged ? PullRequestStatus.Merged : PullRequestStatus.Closed,
        deleteBranch,
      });
    }
  };
  const reopenPR = () => setPRStatusMutation.mutate({ status: PullRequestStatus.Pending });
  const syncPR = () => syncPRMutation.mutate();
  // Back to the list on success - this page's PR is gone, so staying here
  // would just refetch into a 404.
  const deletePR = async () => {
    const confirmed = await confirm(
      `Permanently delete PR "${pr.title}"? Its comments, replies and reviews go with it. This cannot be undone.`,
      { danger: true },
    );
    if (confirmed) deletePRMutation.mutate(undefined, { onSuccess: () => router.push('/') });
  };
  const unresolvedCount = comments.filter((c) => !c.comment.resolved).length;
  const effectiveExpandedFiles = new Set(
    files.filter((f) => expansion.isExpanded(f.path)).map((f) => f.path),
  );

  // Preserved across tab links so switching tabs and back doesn't lose the
  // commit selection, even though the Conversation tab itself ignores it.
  const commitQuery = buildQuery({ commit: selectedCommit, view });
  const filesHref = `/prs/${id}${commitQuery}`;
  const conversationHref = `/prs/${id}/conversation${commitQuery}`;
  const stackTab = data.stack && {
    href: `/prs/${id}/stack${commitQuery}`,
    size: data.stack.length,
    stale: data.stack.some((e) => e.stale),
  };

  const displayedCommit = displayedCommitSha
    ? displayCommits.find((c) => c.sha === displayedCommitSha)
    : undefined;

  return (
    <main className="container pr-detail">
      {commitNotice && (
        <Alert
          color="yellow"
          mb="md"
          withCloseButton
          closeButtonLabel="Dismiss"
          onClose={() => setCommitNotice(null)}
        >
          {commitNotice}
        </Alert>
      )}
      {!data.repoAvailable && <RepoGoneNotice repoPath={pr.repo_path} prUuid={pr.uuid} />}
      <PRHeader
        pr={pr}
        statusChanging={setPRStatusMutation.isPending}
        syncing={syncPRMutation.isPending}
        deleting={deletePRMutation.isPending}
        repoAvailable={data.repoAvailable}
        pushStatus={data.pushStatus}
        onClose={closePR}
        onReopen={reopenPR}
        onSync={syncPR}
        onDelete={deletePR}
      />

      <div ref={tabbarRef} className="pr-tabbar">
        <div className="pr-tabbar-left">
          <PRTabs
            activeTab={activeTab}
            filesHref={filesHref}
            conversationHref={conversationHref}
            filesCount={files.length}
            unresolvedCount={unresolvedCount}
            stackTab={stackTab}
          />
          {activeTab === 'files' && (
            <FilesToolbar
              commits={displayCommits}
              selectedCommit={selectedCommit}
              selectCommit={selectCommit}
              reviewedCommits={data.reviewedCommits}
              partiallyReviewedCommits={partiallyReviewedCommits}
              previousPR={previousPR}
              nextPR={nextPR}
              onExpandAll={expandAll}
              onCollapseAll={collapseAll}
              canExpand={effectiveExpandedFiles.size < files.length}
              hideWhitespace={
                data.repoAvailable
                  ? { on: hideWhitespace, onToggle: () => setHideWhitespace(!hideWhitespace) }
                  : null
              }
              autosquash={
                data.repoAvailable && (hasFixupCommits || autosquashOn)
                  ? {
                      on: autosquashOn,
                      title: autosquashTooltip(autosquash, data.commits.length),
                      onToggle: toggleAutosquash,
                    }
                  : null
              }
              commitReviewed={
                displayedCommitSha
                  ? {
                      reviewed: isDisplayedCommitReviewed(),
                      onToggle: toggleDisplayedCommitReviewed,
                    }
                  : null
              }
            />
          )}
        </div>
        <ReviewPanel
          status={pr.status}
          reviewSummary={reviewSummary}
          setReviewSummary={setReviewSummary}
          submitting={submitReviewMutation.isPending}
          submitReview={submitReview}
        />
      </div>

      {/* Layout: Sidebar + Main */}
      <div className={`pr-layout ${activeTab !== 'files' ? 'single-column' : ''}`}>
        {activeTab === 'files' && (
          <PRSidebar
            files={files}
            expandedFiles={effectiveExpandedFiles}
            collapsedFolders={collapsedFolders}
            setCollapsedFolders={setCollapsedFolders}
            toggleFile={expansion.toggle}
            scrollToDiff={keyboard.goToFile}
          />
        )}

        {/* Main Diff View */}
        <div className="pr-main">
          <RefLinksContext
            value={
              resolveRef
                ? {
                    resolveRef,
                    onJumpToComment: (uuid) => {
                      const item = data.comments.find((c) => c.comment.uuid === uuid);
                      if (item) jumpToComment(item.comment);
                    },
                  }
                : null
            }
          >
            <TargetedCommentContext value={targetedCommentUuid}>
              <CommentThreadContext value={threadActions}>
                {activeTab === 'files' ? (
                  <>
                    {autosquash && <AutosquashNotice view={autosquash} />}
                    {displayedCommitSha && displayedCommit && (
                      <CommitMessagePanel
                        commit={displayedCommit}
                        absorbed={displayedSquashed?.absorbed}
                        messageNeedsEdit={displayedSquashed?.messageNeedsEdit}
                        comments={getCommitMessageComments(displayedCommitSha)}
                        isMessageReviewed={isDisplayedMessageReviewed()}
                        messageReviewedVia={
                          findReviewedMessageMark(data.reviewedMessages, displayedCommitSha)?.via
                        }
                        toggleMessageReviewed={toggleDisplayedMessageReviewed}
                        draft={draft}
                        addComment={addCommitMessageComment}
                      />
                    )}
                    {files.map((file) => (
                      <FileDiffCard
                        key={file.path}
                        file={file}
                        diff={diff}
                        whitespaceHidden={data.whitespaceHidden}
                        whitespaceOnly={data.whitespaceOnlyPaths.includes(file.path)}
                        fileComments={getFileComments(file.path)}
                        commitSpecificComments={getCommitSpecificFileComments(file.path)}
                        commits={labelCommits}
                        displayedCommitSha={displayedCommitSha}
                        contextLines={contextLines}
                        repoPath={data.repoAvailable ? pr.repo_path : null}
                        isReviewed={isFileReviewed(file.path)}
                        reviewedVia={
                          findReviewedMark(data.reviewedFiles, file.path, displayedCommitSha)?.via
                        }
                        toggleReviewed={() => toggleFileReviewed(file.path)}
                        prId={id}
                        onJumpToComment={jumpToComment}
                        isCurrent={keyboard.currentFile === file.path}
                        isExpanded={effectiveExpandedFiles.has(file.path)}
                        toggleFile={expansion.toggle}
                        isPreview={previewMode.has(file.path)}
                        togglePreview={togglePreview}
                        draft={draft}
                        addComment={addComment}
                        reviewedChanges={data.reviewedChanges[file.path] ?? []}
                        pendingReviewedChanges={Object.fromEntries(
                          pendingReviewedChanges
                            .filter(
                              (p) =>
                                p.filePath === file.path &&
                                p.commitSha === displayedCommitSha &&
                                p.ignoreWhitespace === data.whitespaceHidden,
                            )
                            .map((p) => [p.index, p.reviewed]),
                        )}
                        onToggleChangeReviewed={(change, index, reviewed) =>
                          setChangeReviewedMutation.mutate({
                            filePath: file.path,
                            commitSha: displayedCommitSha,
                            change: change.text,
                            ignoreWhitespace: data.whitespaceHidden,
                            index,
                            reviewed,
                          })
                        }
                      />
                    ))}
                  </>
                ) : activeTab === 'stack' ? (
                  // A /stack link can outlive the stack (its parent merged or
                  // closed), so say so rather than showing an empty tab.
                  data.stack ? (
                    <StackNavigator stack={data.stack} currentUuid={pr.uuid} />
                  ) : (
                    <p className="stack-panel-hint">This PR isn&apos;t part of a stack.</p>
                  )
                ) : (
                  // PR-wide, deliberately not filtered by selectedCommit - the
                  // Conversation tab always shows every thread regardless of
                  // which commit is selected in the sidebar (see getFileComments
                  // above, which the Files tab uses instead).
                  <ConversationTab
                    description={pr.description}
                    onSaveDescription={(description) =>
                      updateDescriptionMutation.mutateAsync(description)
                    }
                    comments={comments}
                    commits={labelCommits}
                    prId={id}
                    onJumpToComment={jumpToComment}
                  />
                )}
              </CommentThreadContext>
            </TargetedCommentContext>
          </RefLinksContext>
        </div>
      </div>
    </main>
  );
}
