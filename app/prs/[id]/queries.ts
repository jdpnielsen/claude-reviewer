import {
  keepPreviousData,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import type { CommentReply, CommentWithReplies, PRData } from './types';
import { ApiError, apiClient, buildQuery } from '@/lib/api-client';
import {
  AuthorKind,
  CommentResolutionMode,
  CommentTargetType,
  PullRequestStatus,
  ReviewAction,
  ReviewedTarget,
} from '@/lib/enum';
import type { LineType } from '@/lib/enum';
import { HIDES_PROGRESS } from '@/lib/fetch-progress';

export const prQueryKey = (
  id: string,
  commit: string | null,
  view: string | null,
  hideWhitespace = false,
) => ['pr', id, { commit, view, hideWhitespace }] as const;
export const prCommentsQueryKey = (id: string) => ['pr-comments', id] as const;

// The main PR data (diff/files/commits/pr metadata) for a given commit filter.
// `placeholderData: keepPreviousData` is what replaces the old manual
// `latestRequestRef` race-guard: switching `commit` changes the query key, so
// React Query tracks each commit's request/response independently rather
// than one shared "latest request wins" ref, and keeps showing the previous
// commit's data (with `isFetching: true`) while the new one loads instead of
// unmounting the sidebar/diff pane.
//
// `view` is 'autosquash' for the squashed-history preview (see the
// autosquash field on PRData), null for the branch as it is.
//
// `hideWhitespace` asks for the diff without whitespace-only changes (see
// PRData.whitespaceHidden).
//
// A `commit` the PR doesn't have (see isUnknownCommitError) is an expected
// failure the page handles itself, so it's neither retried nor logged.
export function usePRQuery(
  id: string,
  commit: string | null,
  view: string | null,
  hideWhitespace: boolean,
) {
  return useQuery({
    ...prQueryOptions(id, commit, view, hideWhitespace),
    placeholderData: keepPreviousData,
  });
}

const prQueryOptions = (
  id: string,
  commit: string | null,
  view: string | null,
  hideWhitespace: boolean,
) => ({
  queryKey: prQueryKey(id, commit, view, hideWhitespace),
  queryFn: () =>
    apiClient.get<PRData>(
      `/api/prs/${id}${buildQuery({ commit, view, w: hideWhitespace ? 1 : null })}`,
    ),
  retry: (failureCount: number, error: Error) => !isUnknownCommitError(error) && failureCount < 1,
  meta: { isExpectedError: isUnknownCommitError },
});

// Fetches the PRs before and after this one in its stack, as the commit
// selector's links open them: all of their commits when `allCommits` is set
// (the "All commits" view), otherwise at the commit each opens on. Following
// a link then renders the PR from the cache instead of replacing the page
// with a loader first.
export function usePrefetchAdjacentPRs(
  adjacentPRs: PRData['adjacentPRs'] | undefined,
  allCommits: boolean,
  hideWhitespace: boolean,
) {
  const queryClient = useQueryClient();
  const previous = adjacentPRs?.previous;
  const next = adjacentPRs?.next;
  useEffect(() => {
    for (const adjacent of [previous, next]) {
      if (adjacent) {
        void queryClient.prefetchQuery(
          prQueryOptions(adjacent.uuid, allCommits ? null : adjacent.commit, null, hideWhitespace),
        );
      }
    }
  }, [queryClient, previous, next, allCommits, hideWhitespace]);
}

// GET /api/prs/[id]'s 400 for a `?commit=` that isn't one of the PR's (or
// its autosquash preview's) commits. Its body says where to go instead -
// relocatedTo, inAutosquashPreview - and the page follows that, so this is
// routine: a rebased commit's stale link, or turning the preview on or off
// with a commit selected that the other view doesn't have.
export const isUnknownCommitError = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.status === 400 &&
  typeof error.data === 'object' &&
  error.data !== null &&
  'relocatedTo' in error.data;

export const prVersionQueryKey = (id: string) => ['pr-version', id] as const;

// How often the page requests GET /api/prs/[id]/version.
const VERSION_POLL_INTERVAL = 5000;
// How often the comments query is fetched when the version doesn't change,
// for what changes only in git, such as a branch in the stack moving.
const COMMENTS_FALLBACK_INTERVAL = 60_000;

// Deliberately separate from usePRQuery: only comments/status/commits are
// refreshed in the background, so a large diff never gets silently
// re-fetched/re-rendered just because the polling tick fired.
//
// The whole PR is requested again only when GET /api/prs/[id]/version returns
// a version other than the one the last response has (see getPRDataVersion),
// which the page requests every 5s, and otherwise every minute.
export function usePRCommentsPollQuery(id: string) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: prCommentsQueryKey(id),
    queryFn: () => apiClient.get<PRData>(`/api/prs/${id}`),
    refetchInterval: COMMENTS_FALLBACK_INTERVAL,
  });
  const versionQuery = useQuery({
    queryKey: prVersionQueryKey(id),
    queryFn: () => apiClient.get<{ version: string }>(`/api/prs/${id}/version`),
    refetchInterval: VERSION_POLL_INTERVAL,
  });
  const loadedVersion = query.data?.version;
  const latestVersion = versionQuery.data?.version;
  const { isFetching } = query;
  useEffect(() => {
    if (loadedVersion && latestVersion && latestVersion !== loadedVersion && !isFetching) {
      void queryClient.invalidateQueries({ queryKey: prCommentsQueryKey(id), exact: true });
    }
  }, [queryClient, id, loadedVersion, latestVersion, isFetching]);
  return query;
}

function updateComments(
  queryClient: QueryClient,
  id: string,
  updater: (comments: CommentWithReplies[]) => CommentWithReplies[],
) {
  queryClient.setQueryData<PRData>(prCommentsQueryKey(id), (old) =>
    old ? { ...old, comments: updater(old.comments) } : old,
  );
}

interface AddCommentParams {
  content: string;
  commitSha: string | null;
  targetType?: CommentTargetType;
  // Required for a line comment; unused (sentinel values applied server-side)
  // for a commit_message comment, which has no file/line to anchor to.
  filePath?: string;
  lineNumber?: number;
  endLineNumber?: number;
  lineType?: LineType;
  // Old-side range, when the comment also spans an adjacent deleted-line
  // block - see CommentingAt.pairedStartLine/pairedEndLine.
  pairedLineNumber?: number;
  pairedEndLineNumber?: number;
  resolutionMode?: CommentResolutionMode;
}

export function useAddCommentMutation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: HIDES_PROGRESS,
    mutationFn: (params: AddCommentParams) =>
      apiClient.post<{ uuid: string }>(`/api/prs/${id}/comments`, params),
    onMutate: (params) => {
      const tempUuid = `temp-${Date.now()}`;
      const newCommentObj: CommentWithReplies = {
        comment: {
          id: Date.now(),
          uuid: tempUuid,
          file_path: params.filePath ?? '',
          line_number: params.lineNumber ?? 0,
          end_line_number: params.endLineNumber ?? 0,
          commit_sha: params.commitSha,
          target_type: params.targetType ?? CommentTargetType.Line,
          line_type: params.lineType ?? 'new',
          content: params.content,
          resolved: false,
          resolution_mode: params.resolutionMode ?? CommentResolutionMode.Fix,
          // The web UI's own comment form only ever creates a line or
          // commit-message comment - a review-summary comment is only ever
          // created server-side, from submitReview.
          review_action: null,
          created_at: new Date().toISOString(),
          paired_line_number: params.pairedLineNumber ?? null,
          paired_end_line_number: params.pairedEndLineNumber ?? null,
          // Only ever populated server-side, from the actual blob the
          // comment was made against - never known at optimistic-insert time.
          anchor_content: null,
          anchor_context_before: null,
          anchor_context_after: null,
          author: null,
          author_kind: AuthorKind.Human,
          source_url: null,
          edited_at: null,
        },
        replies: [],
      };
      updateComments(queryClient, id, (comments) => [...comments, newCommentObj]);
      return { tempUuid };
    },
    onSuccess: (result, _params, context) => {
      updateComments(queryClient, id, (comments) =>
        comments.map((c) =>
          c.comment.uuid === context.tempUuid
            ? { ...c, comment: { ...c.comment, uuid: result.uuid } }
            : c,
        ),
      );
    },
    onError: (_err, _params, context) => {
      alert('Error adding comment');
      updateComments(queryClient, id, (comments) =>
        comments.filter((c) => c.comment.uuid !== context?.tempUuid),
      );
    },
  });
}

type EditCommentParams = {
  uuid: string;
  content: string;
  resolutionMode?: CommentResolutionMode;
};

export function useEditCommentMutation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: HIDES_PROGRESS,
    mutationFn: (params: EditCommentParams) =>
      apiClient.patch(`/api/prs/${id}/comments`, {
        commentUuid: params.uuid,
        content: params.content,
        resolutionMode: params.resolutionMode,
      }),
    onMutate: (params) => {
      let original: CommentWithReplies | undefined;
      updateComments(queryClient, id, (comments) =>
        comments.map((c) => {
          if (c.comment.uuid !== params.uuid) return c;
          original = c;
          const comment = { ...c.comment, content: params.content };
          if (params.resolutionMode) comment.resolution_mode = params.resolutionMode;
          return { ...c, comment };
        }),
      );
      return { original };
    },
    onError: (_err, params, context) => {
      alert('Error updating comment');
      if (context?.original) {
        const original = context.original;
        updateComments(queryClient, id, (comments) =>
          comments.map((c) => (c.comment.uuid === params.uuid ? original : c)),
        );
      }
    },
  });
}

// Rewrite one comment's replies in the cached comments.
function updateReplies(
  queryClient: QueryClient,
  id: string,
  commentUuid: string,
  updater: (replies: CommentReply[]) => CommentReply[],
) {
  updateComments(queryClient, id, (comments) =>
    comments.map((c) =>
      c.comment.uuid === commentUuid ? { ...c, replies: updater(c.replies) } : c,
    ),
  );
}

interface EditReplyParams {
  commentUuid: string;
  uuid: string;
  content: string;
}

export function useEditReplyMutation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: HIDES_PROGRESS,
    mutationFn: (params: EditReplyParams) =>
      apiClient.patch(`/api/prs/${id}/comments`, {
        replyUuid: params.uuid,
        content: params.content,
      }),
    onMutate: async (params) => {
      // An in-flight poll would land the old text over the edit.
      await queryClient.cancelQueries({ queryKey: prCommentsQueryKey(id) });
      let original: CommentReply | undefined;
      updateReplies(queryClient, id, params.commentUuid, (replies) =>
        replies.map((r) => {
          if (r.uuid !== params.uuid) return r;
          original = r;
          return { ...r, content: params.content };
        }),
      );
      return { original };
    },
    onError: (_err, params, context) => {
      alert('Error updating reply');
      const original = context?.original;
      if (original) {
        updateReplies(queryClient, id, params.commentUuid, (replies) =>
          replies.map((r) => (r.uuid === params.uuid ? original : r)),
        );
      }
    },
    // Refetch for edited_at, which only the server stamps.
    onSettled: () => queryClient.invalidateQueries({ queryKey: prCommentsQueryKey(id) }),
  });
}

interface DeleteReplyParams {
  commentUuid: string;
  uuid: string;
}

export function useDeleteReplyMutation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: HIDES_PROGRESS,
    mutationFn: (params: DeleteReplyParams) =>
      apiClient.delete(`/api/prs/${id}/comments${buildQuery({ replyUuid: params.uuid })}`),
    onMutate: async (params) => {
      // See useDeleteCommentMutation: an in-flight poll would bring it back.
      await queryClient.cancelQueries({ queryKey: prCommentsQueryKey(id) });
      let original: { reply: CommentReply; index: number } | undefined;
      updateReplies(queryClient, id, params.commentUuid, (replies) => {
        const index = replies.findIndex((r) => r.uuid === params.uuid);
        if (index === -1) return replies;
        original = { reply: replies[index], index };
        return replies.filter((_, i) => i !== index);
      });
      return { original };
    },
    onError: (_err, params, context) => {
      alert('Error deleting reply');
      const original = context?.original;
      if (original) {
        updateReplies(queryClient, id, params.commentUuid, (replies) => [
          ...replies.slice(0, original.index),
          original.reply,
          ...replies.slice(original.index),
        ]);
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: prCommentsQueryKey(id) }),
  });
}

interface AddReplyParams {
  commentUuid: string;
  content: string;
  authorName: string;
}

export function useAddReplyMutation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: HIDES_PROGRESS,
    mutationFn: (params: AddReplyParams) =>
      apiClient.post<{ uuid: string }>(`/api/prs/${id}/comments`, {
        commentUuid: params.commentUuid,
        content: params.content,
      }),
    onMutate: (params) => {
      const tempReply: CommentReply = {
        id: Date.now(),
        uuid: `temp-${Date.now()}`,
        author: params.authorName,
        author_kind: AuthorKind.Human,
        content: params.content,
        source_url: null,
        edited_at: null,
        created_at: new Date().toISOString(),
      };
      updateComments(queryClient, id, (comments) =>
        comments.map((c) =>
          c.comment.uuid === params.commentUuid ? { ...c, replies: [...c.replies, tempReply] } : c,
        ),
      );
      return { tempUuid: tempReply.uuid };
    },
    onSuccess: (result, params, context) => {
      updateComments(queryClient, id, (comments) =>
        comments.map((c) =>
          c.comment.uuid === params.commentUuid
            ? {
                ...c,
                replies: c.replies.map((r) =>
                  r.uuid === context.tempUuid ? { ...r, uuid: result.uuid } : r,
                ),
              }
            : c,
        ),
      );
    },
    onError: (_err, params, context) => {
      alert('Error adding reply');
      updateComments(queryClient, id, (comments) =>
        comments.map((c) =>
          c.comment.uuid === params.commentUuid
            ? { ...c, replies: c.replies.filter((r) => r.uuid !== context?.tempUuid) }
            : c,
        ),
      );
    },
  });
}

interface ResolveCommentParams {
  uuid: string;
  resolved: boolean;
}

export function useResolveCommentMutation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: HIDES_PROGRESS,
    mutationFn: (params: ResolveCommentParams) =>
      apiClient.patch(`/api/prs/${id}/comments`, {
        commentUuid: params.uuid,
        resolved: params.resolved,
      }),
    onMutate: (params) => {
      updateComments(queryClient, id, (comments) =>
        comments.map((c) =>
          c.comment.uuid === params.uuid
            ? { ...c, comment: { ...c.comment, resolved: params.resolved } }
            : c,
        ),
      );
    },
    onError: (_err, params) => {
      alert('Error updating comment');
      updateComments(queryClient, id, (comments) =>
        comments.map((c) =>
          c.comment.uuid === params.uuid
            ? { ...c, comment: { ...c.comment, resolved: !params.resolved } }
            : c,
        ),
      );
    },
  });
}

export function useDeleteCommentMutation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: HIDES_PROGRESS,
    mutationFn: (commentUuid: string) =>
      apiClient.delete(`/api/prs/${id}/comments${buildQuery({ uuid: commentUuid })}`),
    onMutate: async (commentUuid) => {
      // A poll already in flight was answered before the delete, so letting
      // it land would put the comment back until the next one.
      await queryClient.cancelQueries({ queryKey: prCommentsQueryKey(id) });
      let original: CommentWithReplies | undefined;
      updateComments(queryClient, id, (comments) =>
        comments.filter((c) => {
          if (c.comment.uuid !== commentUuid) return true;
          original = c;
          return false;
        }),
      );
      return { original };
    },
    onError: (_err, _commentUuid, context) => {
      alert('Error deleting comment');
      if (context?.original) {
        const original = context.original;
        updateComments(queryClient, id, (comments) => [...comments, original]);
      }
    },
    // Cancelling a poll's first fetch leaves nothing to update optimistically
    // (the page falls back to the PR query's comments), so refetch either way.
    onSettled: () => queryClient.invalidateQueries({ queryKey: prCommentsQueryKey(id) }),
  });
}

// Every cached PRData: each PR page's polled query and its usePRQuery
// variants. A PR's status is also in the stack of every PR stacked with it.
const PR_DATA_QUERIES = [{ queryKey: ['pr'] }, { queryKey: ['pr-comments'] }];

// Sets PR `uuid`'s status in every cached PRData, as its own pr.status and
// as its entry in a stack. Returns the data it replaced, for restoreQueries.
async function setCachedPRStatus(
  queryClient: QueryClient,
  uuid: string,
  status: PullRequestStatus,
): Promise<[readonly unknown[], PRData | undefined][]> {
  await Promise.all(PR_DATA_QUERIES.map((filter) => queryClient.cancelQueries(filter)));
  const previous = PR_DATA_QUERIES.flatMap((filter) => queryClient.getQueriesData<PRData>(filter));
  for (const filter of PR_DATA_QUERIES) {
    queryClient.setQueriesData<PRData>(filter, (old) => {
      if (!old?.pr) return old;
      return {
        ...old,
        pr: old.pr.uuid === uuid ? { ...old.pr, status } : old.pr,
        stack: old.stack && old.stack.map((e) => (e.uuid === uuid ? { ...e, status } : e)),
      };
    });
  }
  return previous;
}

function restoreQueries(
  queryClient: QueryClient,
  previous: [readonly unknown[], PRData | undefined][],
) {
  for (const [key, data] of previous) queryClient.setQueryData(key, data);
}

type SubmitReviewParams = {
  action: typeof ReviewAction.Approve | typeof ReviewAction.RequestChanges;
  summary: string;
};

// Shows the review's status, here and in the stack of every PR stacked with
// this one, and its summary comment before the request completes.
export function useSubmitReviewMutation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: HIDES_PROGRESS,
    mutationFn: (params: SubmitReviewParams) => apiClient.post(`/api/prs/${id}/review`, params),
    onMutate: async ({ action, summary }) => {
      const status =
        action === ReviewAction.Approve
          ? PullRequestStatus.Approved
          : PullRequestStatus.ChangesRequested;
      const previous = await setCachedPRStatus(queryClient, id, status);
      // The review-summary comment the server adds, as submitReview's
      // route makes it.
      if (summary.trim()) {
        const now = new Date().toISOString();
        const comment: CommentWithReplies = {
          comment: {
            id: Date.now(),
            uuid: `temp-${Date.now()}`,
            file_path: '',
            line_number: 0,
            end_line_number: 0,
            commit_sha: null,
            target_type: CommentTargetType.ReviewSummary,
            line_type: 'new',
            content: summary,
            resolved: false,
            resolution_mode: CommentResolutionMode.Fix,
            review_action: action,
            created_at: now,
            paired_line_number: null,
            paired_end_line_number: null,
            anchor_content: null,
            anchor_context_before: null,
            anchor_context_after: null,
            author: null,
            author_kind: AuthorKind.Human,
            source_url: null,
            edited_at: null,
          },
          replies: [],
        };
        updateComments(queryClient, id, (comments) => [...comments, comment]);
      }
      return { previous };
    },
    onError: (_err, _params, context) => {
      alert('Error submitting review');
      if (context) restoreQueries(queryClient, context.previous);
    },
    // Every PR page's data, since any of them can show this PR in its stack,
    // and the PR list.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['pr'] }),
        queryClient.invalidateQueries({ queryKey: ['pr-comments'] }),
        queryClient.invalidateQueries({ queryKey: ['prs'] }),
      ]),
  });
}

// Open/close a PR from the web UI (close -> 'closed' or 'merged', reopen ->
// 'pending'). Closing moves the PRs stacked on it, so their queries are
// refreshed too. `deleteBranch` deletes the PR's local branch after closing;
// when the server keeps it (see lib/close-pr.ts), the reason is shown.
// Invalidates the polled query since that's the source of `pr.status` in the
// merged page data (see usePRCommentsPollQuery and page.tsx's `data`).
export function useSetPRStatusMutation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { status: PullRequestStatus; deleteBranch?: boolean }) =>
      apiClient.patch<{ branchKept?: string | null }>(`/api/prs/${id}`, vars),
    onSuccess: (response) => {
      if (response?.branchKept) alert(response.branchKept);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: prCommentsQueryKey(id) }),
        queryClient.invalidateQueries({ queryKey: ['pr'] }),
        queryClient.invalidateQueries({ queryKey: ['prs'] }),
      ]);
    },
    onError: (error) => alert(`Error updating PR status: ${error.message}`),
  });
}

// Replace the PR's description (web-UI equivalent of the CLI's
// `update --description`). page.tsx reads the description from the polled
// query, falling back to usePRQuery's, so both are refreshed - the prefix
// match on ['pr', id] covers every commit/view variant of the latter. Errors
// are left to the caller, which keeps the editor open with the draft intact.
export function useUpdatePRDescriptionMutation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (description: string) => apiClient.patch(`/api/prs/${id}`, { description }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: prCommentsQueryKey(id) }),
        queryClient.invalidateQueries({ queryKey: ['pr', id] }),
      ]),
  });
}

// Permanently remove the PR and all its review data (web-UI equivalent of the
// CLI's `delete`). Runs no git server-side, so this works even when the PR's
// checkout is gone - which is the case it mainly exists for, since such a PR
// can no longer be synced or closed with its stack moved and would otherwise be stuck in the list
// forever. The caller navigates away on success; the PR's own queries are left
// alone deliberately (refetching a deleted PR would just 404).
export function useDeletePRMutation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiClient.delete(`/api/prs/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['prs'] }),
    onError: (error) => alert(`Delete failed: ${error.message}`),
  });
}

export type ReviewedMarkParams = {
  // Mark (true) or unmark (false).
  reviewed: boolean;
} & (
  | { target: typeof ReviewedTarget.File; filePath: string; commitSha: string | null }
  | { target: typeof ReviewedTarget.Message; commitSha: string }
  | {
      target: typeof ReviewedTarget.Commit;
      commitSha: string;
      // The paths in the commit's diff, for showing the marks before the
      // request completes. Not sent.
      filePaths: string[];
    }
);

const reviewedMarkMutationKey = (id: string) => ['reviewed-mark', id] as const;

const REVIEWED_TARGET_NAMES: Record<ReviewedTarget, string> = {
  [ReviewedTarget.File]: 'file',
  [ReviewedTarget.Message]: 'commit message',
  [ReviewedTarget.Commit]: 'commit',
};

function sendReviewedMark(id: string, params: ReviewedMarkParams) {
  const base = `/api/prs/${id}/reviewed`;
  switch (params.target) {
    case ReviewedTarget.File: {
      const { filePath, commitSha } = params;
      return params.reviewed
        ? apiClient.post(base, { filePath, commitSha })
        : apiClient.delete(`${base}${buildQuery({ file: filePath, commit: commitSha })}`);
    }
    case ReviewedTarget.Message:
      return params.reviewed
        ? apiClient.post(`${base}/message`, { commitSha: params.commitSha })
        : apiClient.delete(`${base}/message${buildQuery({ commit: params.commitSha })}`);
    case ReviewedTarget.Commit:
      return params.reviewed
        ? apiClient.post(`${base}/commit`, { commitSha: params.commitSha })
        : apiClient.delete(`${base}/commit${buildQuery({ commit: params.commitSha })}`);
  }
}

// Marks a file, a commit message or a whole commit (its message and every
// file in its diff) reviewed, or unmarks it. The server works out whether a
// mark is current and the marks linked to it through the autosquash preview
// (see lib/reviewed-cascade.ts), so the mutation stays pending until the
// polled query is refetched, and usePendingReviewedMarks covers the time
// until the new marks load. Unmarking a file also refreshes the PR query:
// it unmarks the file's changes, which reviewedChanges on that query lists.
export function useSetReviewedMutation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: reviewedMarkMutationKey(id),
    meta: HIDES_PROGRESS,
    mutationFn: (params: ReviewedMarkParams) => sendReviewedMark(id, params),
    onSuccess: (_result, params) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: prCommentsQueryKey(id) }),
        !params.reviewed &&
          params.target === ReviewedTarget.File &&
          queryClient.invalidateQueries({ queryKey: ['pr', id] }),
      ]),
    onError: (_error, params) =>
      alert(
        `Error ${params.reviewed ? 'marking' : 'unmarking'} ${REVIEWED_TARGET_NAMES[params.target]} reviewed`,
      ),
  });
}

// The marks and unmarks of useSetReviewedMutation still pending, oldest
// first, for showing them before the polled query has them (see
// applyPendingMarks). A failed one is removed from them, so what it marked
// shows as it was.
export function usePendingReviewedMarks(id: string): ReviewedMarkParams[] {
  return useMutationState({
    filters: { mutationKey: reviewedMarkMutationKey(id), status: 'pending' },
    select: (mutation) => mutation.state.variables as ReviewedMarkParams,
  });
}

export type ChangeReviewedParams = {
  filePath: string;
  commitSha: string | null;
  // DiffChange.text of the change.
  change: string;
  // Set when the change is in a diff without whitespace-only changes (see
  // PRData.whitespaceHidden).
  ignoreWhitespace: boolean;
  // The change's index in diffChanges of the diff shown, for showing the
  // mark before the request completes. Not sent.
  index: number;
  // Mark (true) or unmark (false).
  reviewed: boolean;
};

const changeReviewedMutationKey = (id: string) => ['change-reviewed', id] as const;

// Marks one change in a file reviewed, or unmarks it. The PR query
// includes reviewedChanges for the diff on screen, so it's refreshed with
// the polled one. The mutation stays pending until both are refetched, so
// usePendingReviewedChanges covers the time until the new marks load.
export function useSetChangeReviewedMutation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: HIDES_PROGRESS,
    mutationKey: changeReviewedMutationKey(id),
    mutationFn: ({ index: _index, reviewed, ...body }: ChangeReviewedParams) =>
      reviewed
        ? apiClient.post(`/api/prs/${id}/reviewed/change`, body)
        : apiClient.delete(`/api/prs/${id}/reviewed/change`, { body }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: prCommentsQueryKey(id) }),
        queryClient.invalidateQueries({ queryKey: ['pr', id] }),
      ]),
    onError: () => alert('Error marking change reviewed'),
  });
}

// The marks and unmarks of useSetChangeReviewedMutation still pending,
// oldest first, for showing them before the PR query has them. A failed one
// is removed from them, so its change shows as it was.
export function usePendingReviewedChanges(id: string): ChangeReviewedParams[] {
  return useMutationState({
    filters: { mutationKey: changeReviewedMutationKey(id), status: 'pending' },
    select: (mutation) => mutation.state.variables as ChangeReviewedParams,
  });
}

// Re-pull the branch diff (web-UI equivalent of the CLI's `update`). This
// rewrites the diff/files/commits *and* may reset status to pending, so it
// invalidates both the main PR query (all commit-filtered variants, matched by
// the `['pr', id]` key prefix) and the polled comments/status query.
export function useSyncPRMutation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiClient.post(`/api/prs/${id}/sync`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pr', id] });
      queryClient.invalidateQueries({ queryKey: prCommentsQueryKey(id) });
    },
    onError: (error) => alert(`Sync failed: ${error.message}`),
  });
}
