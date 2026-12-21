import type { ReviewedMarkParams } from './queries';
import type {
  Comment,
  CommitInfo,
  FileInfo,
  PRData,
  ReviewedMark,
  ReviewedMessageMark,
} from './types';
import type { PRViewTab } from '@/components/pr/header/PRTabs';
import { buildQuery } from '@/lib/api-client';
import { CommentTargetType, LineType, ReviewedTarget, ReviewedVia } from '@/lib/enum';

// Limit lines rendered per file for performance on large diffs.
export const MAX_LINES_DEFAULT = 300;

// Generated/vendored lockfiles whose diffs are rarely worth reading
// line-by-line - collapsed by default regardless of size. Matched on
// basename so they're caught in any subdirectory (e.g. a monorepo package).
const NOISY_DEFAULT_COLLAPSE_FILENAMES = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'Cargo.lock',
  'poetry.lock',
  'Pipfile.lock',
  'uv.lock',
  'composer.lock',
  'Gemfile.lock',
  'go.sum',
  'mix.lock',
  'flake.lock',
]);

// A file starts collapsed if it's already been marked reviewed, it's a
// known-noisy lockfile, the repo marks it generated (FileInfo.generated), or
// its diff is large enough to hit the MAX_LINES_DEFAULT render cap anyway -
// in all four cases expanding it by default just adds scroll weight nobody's
// about to read. Everything else opens expanded so reviewers see the change
// without extra clicks.
export const shouldCollapseByDefault = (file: FileInfo, isReviewed: boolean): boolean => {
  if (isReviewed || file.generated) return true;
  const basename = file.path.split('/').pop() ?? file.path;
  if (NOISY_DEFAULT_COLLAPSE_FILENAMES.has(basename)) return true;
  return file.additions + file.deletions > MAX_LINES_DEFAULT;
};

// The reviewed mark for `filePath` in a given commit context (null = the
// cumulative/PR-wide diff), if any - a stale (non-current) mark is treated
// the same as no mark at all, so callers don't each need to remember to
// check `current` themselves.
export const findReviewedMark = (
  marks: ReviewedMark[],
  filePath: string,
  commitSha: string | null,
): ReviewedMark | undefined =>
  marks.find((m) => m.file_path === filePath && m.commit_sha === commitSha && m.current);

// The same lookup for a commit message's own mark, with the same
// stale-means-unmarked rule.
export const findReviewedMessageMark = (
  marks: ReviewedMessageMark[],
  commitSha: string | null,
): ReviewedMessageMark | undefined =>
  commitSha === null ? undefined : marks.find((m) => m.commit_sha === commitSha && m.current);

type ReviewedState = Pick<
  PRData,
  'files' | 'reviewedFiles' | 'reviewedMessages' | 'reviewedCommits' | 'reviewedChanges'
>;

// `data`'s marks with the pending ones of usePendingReviewedMarks applied in
// order, each as a current mark made at `markedAt`. Whether a commit is
// reviewed in full is worked out again only for `displayedCommitSha`, whose
// files are `data.files`; another commit leaves reviewedCommits once a mark
// of it is removed. Marks linked through the autosquash preview are left to
// the server.
export const applyPendingMarks = (
  data: ReviewedState,
  pending: ReviewedMarkParams[],
  displayedCommitSha: string | null,
  markedAt: string,
): Omit<ReviewedState, 'files'> => {
  let { reviewedFiles, reviewedMessages, reviewedChanges } = data;
  if (pending.length === 0) return data;
  const unmarkedCommits = new Set<string>();
  const changedCommits = new Set<string>();

  const setFile = (filePath: string, commitSha: string | null, reviewed: boolean) => {
    reviewedFiles = reviewedFiles.filter(
      (m) => m.file_path !== filePath || m.commit_sha !== commitSha,
    );
    if (reviewed) {
      reviewedFiles = [
        ...reviewedFiles,
        { file_path: filePath, commit_sha: commitSha, current: true, marked_at: markedAt },
      ];
    }
  };
  const setMessage = (commitSha: string, reviewed: boolean) => {
    reviewedMessages = reviewedMessages.filter((m) => m.commit_sha !== commitSha);
    if (reviewed) {
      reviewedMessages = [
        ...reviewedMessages,
        { commit_sha: commitSha, current: true, marked_at: markedAt },
      ];
    }
  };

  for (const params of pending) {
    switch (params.target) {
      case ReviewedTarget.File:
        setFile(params.filePath, params.commitSha, params.reviewed);
        // Unmarking a file unmarks its changes too.
        if (!params.reviewed && params.commitSha === displayedCommitSha) {
          const { [params.filePath]: _unmarked, ...rest } = reviewedChanges;
          reviewedChanges = rest;
        }
        break;
      case ReviewedTarget.Message:
        setMessage(params.commitSha, params.reviewed);
        break;
      case ReviewedTarget.Commit:
        if (params.reviewed) {
          for (const filePath of params.filePaths) setFile(filePath, params.commitSha, true);
        } else {
          reviewedFiles = reviewedFiles.filter((m) => m.commit_sha !== params.commitSha);
        }
        setMessage(params.commitSha, params.reviewed);
        break;
    }
    if (params.commitSha === null) continue;
    changedCommits.add(params.commitSha);
    if (!params.reviewed) unmarkedCommits.add(params.commitSha);
  }

  const reviewedInFull = (sha: string) =>
    !!findReviewedMessageMark(reviewedMessages, sha) &&
    data.files.every((f) => findReviewedMark(reviewedFiles, f.path, sha));
  const reviewedCommits = [
    ...data.reviewedCommits.filter((sha) => !changedCommits.has(sha)),
    ...[...changedCommits].filter((sha) =>
      sha === displayedCommitSha
        ? reviewedInFull(sha)
        : data.reviewedCommits.includes(sha) && !unmarkedCommits.has(sha),
    ),
  ];
  return { reviewedFiles, reviewedMessages, reviewedCommits, reviewedChanges };
};

// A derived mark's reviewed button's tooltip - where the mark comes from,
// and what unmarking it removes.
export const VIA_TITLES: Record<ReviewedVia, string> = {
  preview:
    'Reviewed in the autosquash preview, in the commit this one folds into - unmarking unmarks it there too',
  commits: 'Reviewed in every commit folded into this one - unmarking unmarks it there too',
  changes: 'Every change in this file is marked reviewed - unmarking unmarks them',
};

// A multi-file unified diff split into its files' sections, each starting at
// its `diff --git` header. Both ends of a section anchor to line starts, since
// content rows always carry a +/-/space prefix and so can never be mistaken
// for a header.
interface DiffIndex {
  diff: string;
  sections: string[];
  // Each looked-up path's section, split into lines.
  byPath: Map<string, string[] | null>;
}

// The index of the last diff looked up. A PR page renders a card for every
// file, and each card looks up its file several times per render: searching
// the whole diff each time took ~300 ms on a 237-file PR.
let lastIndex: DiffIndex | null = null;

const indexDiff = (diff: string): DiffIndex => {
  if (lastIndex?.diff !== diff) {
    lastIndex = {
      diff,
      sections: diff.split(/^(?=diff --git )/m).filter((s) => s.startsWith('diff --git ')),
      byPath: new Map(),
    };
  }
  return lastIndex;
};

// One file's section of a multi-file unified diff, split into lines, or null
// when the diff doesn't touch the file. Matches on the b/ (new) path alone: a
// renamed file's header reads `diff --git a/old b/new`, and callers only know
// the new path. Callers get the cached array, so they must not change it.
const findFileDiffChunk = (diff: string, filePath: string): readonly string[] | null => {
  const index = indexDiff(diff);
  if (index.byPath.has(filePath)) return index.byPath.get(filePath)!;
  const prefix = 'diff --git a/';
  const suffix = ` b/${filePath}`;
  const section = index.sections.find((s) => {
    const end = s.indexOf('\n');
    const header = end < 0 ? s : s.slice(0, end);
    // The a/ path between prefix and suffix is at least one character.
    return (
      header.startsWith(prefix) &&
      header.endsWith(suffix) &&
      header.length > prefix.length + suffix.length
    );
  });
  let lines: string[] | null = null;
  if (section !== undefined) {
    lines = section.split('\n');
    // Every row of a unified diff carries a prefix character, even an empty
    // context line (a lone space), so a truly empty string can only be what
    // split() leaves behind after the chunk's final newline. Left in, it
    // renders as a blank row and - worse - counts as a context line in the
    // old/new line walk, putting every reader of those numbers one line past
    // the truth.
    while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  }
  index.byPath.set(filePath, lines);
  return lines;
};

// A file's hunks - its @@ headers and the rows under them. Git's extended
// header lines above the first hunk (index, new/deleted file mode, old/new
// mode, similarity, rename from/to, ---/+++) are dropped: the file card's
// badge already says whether a file was added, deleted or renamed, and
// parseFileDiffMeta surfaces what little else is worth showing.
export const parseFileDiff = (diff: string, filePath: string): string[] => {
  const lines = findFileDiffChunk(diff, filePath);
  if (!lines) return [];
  const firstHunk = lines.findIndex((l) => l.startsWith('@@'));
  return firstHunk < 0 ? [] : lines.slice(firstHunk);
};

export interface FileDiffMeta {
  // Set only when an existing file's mode changed (e.g. made executable). A
  // new or deleted file's mode is left out, as GitHub does - it's almost
  // always 100644 and says nothing the change-type badge doesn't.
  modeChange: { from: string; to: string } | null;
  // Git doesn't diff binary content, so such a file has no hunks to show.
  binary: boolean;
}

export const parseFileDiffMeta = (diff: string, filePath: string): FileDiffMeta => {
  const lines = findFileDiffChunk(diff, filePath) ?? [];
  const firstHunk = lines.findIndex((l) => l.startsWith('@@'));
  const header = firstHunk < 0 ? lines : lines.slice(0, firstHunk);
  const oldMode = header.find((l) => l.startsWith('old mode '))?.slice('old mode '.length);
  const newMode = header.find((l) => l.startsWith('new mode '))?.slice('new mode '.length);
  return {
    modeChange: oldMode && newMode ? { from: oldMode, to: newMode } : null,
    binary: header.some((l) => l.startsWith('Binary files ') || l === 'GIT binary patch'),
  };
};

// Extracts the current text of a line range on a given side of the diff,
// for seeding a suggestion's fenced block with the code it would replace.
// Replays the same hunk-relative old/new line-counting walk FileDiffCard
// uses to compute anchorLine while rendering, so the line numbers here mean
// the same thing they do everywhere else in the diff viewer.
export const getRangeTextFromDiff = (
  diffLines: string[],
  startLine: number,
  endLine: number,
  lineType: LineType,
): string[] => {
  let oldLineNum = 0;
  let newLineNum = 0;
  const result: string[] = [];

  for (const line of diffLines) {
    if (line.startsWith('@@')) {
      const match = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)/);
      if (match) {
        oldLineNum = parseInt(match[1]) - 1;
        newLineNum = parseInt(match[2]) - 1;
      }
      continue;
    }

    let anchorLine: number;
    if (line.startsWith('+')) {
      anchorLine = ++newLineNum;
    } else if (line.startsWith('-')) {
      anchorLine = ++oldLineNum;
    } else {
      oldLineNum++;
      anchorLine = ++newLineNum;
    }

    const sideMatches = line.startsWith('-')
      ? lineType === LineType.Old
      : lineType !== LineType.Old;
    if (sideMatches && anchorLine >= startLine && anchorLine <= endLine) {
      result.push(line.slice(1));
    }
  }

  return result;
};

// The line a comment's anchor content matched - see findAnchorMatchInDiff.
export interface AnchorMatch {
  anchorLine: number;
  lineType: LineType;
}

// Tries to place a comment made against one specific commit's diff at its
// corresponding line in a DIFFERENT diff (the cumulative one) - so it can
// render inline there instead of only in a separate commit-tagged list. Matches
// on the comment's captured anchor_content (exact, trimmed) among diffLines on
// the requested side, using the same side-matching rule DiffLines' own
// inline-comment lookup uses (an Old-side comment only matches a removed
// line; a New-side comment matches an added OR an unchanged context line).
// A single match is trusted outright; multiple exact-content matches (e.g. a
// bare "}") are narrowed using the captured 3-line context, mirroring
// lib/comment-relocation.ts's same tiered approach. Returns null - meaning
// "don't guess" - when there's no anchor_content to match on, or the match
// stays ambiguous even after narrowing.
export const findAnchorMatchInDiff = (
  diffLines: string[],
  anchorContent: string | null,
  anchorContextBefore: string | null,
  anchorContextAfter: string | null,
  lineType: LineType,
): AnchorMatch | null => {
  if (!anchorContent) return null;
  const trimmedAnchor = anchorContent.trim();

  let oldLineNum = 0;
  let newLineNum = 0;
  // Every line on the requested side, in diff order, so context lookups can
  // walk immediately before/after a candidate.
  const sideLines: { text: string; anchorLine: number }[] = [];
  const candidateIdxs: number[] = [];

  for (const line of diffLines) {
    if (line.startsWith('@@')) {
      const match = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)/);
      if (match) {
        oldLineNum = parseInt(match[1], 10) - 1;
        newLineNum = parseInt(match[2], 10) - 1;
      }
      continue;
    }

    let anchorLine: number;
    let sideMatches: boolean;
    if (line.startsWith('+')) {
      newLineNum++;
      anchorLine = newLineNum;
      sideMatches = lineType !== LineType.Old;
    } else if (line.startsWith('-')) {
      oldLineNum++;
      anchorLine = oldLineNum;
      sideMatches = lineType === LineType.Old;
    } else {
      oldLineNum++;
      newLineNum++;
      anchorLine = newLineNum;
      sideMatches = lineType !== LineType.Old;
    }

    if (!sideMatches) continue;
    const text = line.slice(1).trim();
    if (text === trimmedAnchor) candidateIdxs.push(sideLines.length);
    sideLines.push({ text, anchorLine });
  }

  if (candidateIdxs.length === 0) return null;
  if (candidateIdxs.length === 1) {
    return { anchorLine: sideLines[candidateIdxs[0]].anchorLine, lineType };
  }

  const beforeLines = anchorContextBefore
    ? anchorContextBefore.split('\n').map((l) => l.trim())
    : [];
  const afterLines = anchorContextAfter ? anchorContextAfter.split('\n').map((l) => l.trim()) : [];
  if (beforeLines.length === 0 && afterLines.length === 0) return null;

  const narrowed = candidateIdxs.filter((idx) => {
    for (let j = 0; j < beforeLines.length; j++) {
      const checkIdx = idx - beforeLines.length + j;
      if (sideLines[checkIdx]?.text !== beforeLines[j]) return false;
    }
    for (let j = 0; j < afterLines.length; j++) {
      const checkIdx = idx + 1 + j;
      if (sideLines[checkIdx]?.text !== afterLines[j]) return false;
    }
    return true;
  });

  return narrowed.length === 1 ? { anchorLine: sideLines[narrowed[0]].anchorLine, lineType } : null;
};

// A shift-click range whose two ends fall on opposite sides (an added line
// and a removed line) can only become one comment when the rows between
// them, inclusive, are ALL '+'/'-' lines - i.e. one contiguous "replace"
// block in the hunk, with no context line or hunk header in between. That's
// the only shape where "the deleted line" and "the added line" are
// unambiguously the same change. Bounded strictly by the two clicked rows
// (not expanded to the block's full extent), mirroring the same-side
// shift-click behavior in FileDiffCard.
export const getCrossSideRange = (
  diffLines: string[],
  rowIdxA: number,
  rowIdxB: number,
): { oldStart: number; oldEnd: number; newStart: number; newEnd: number } | null => {
  const lo = Math.min(rowIdxA, rowIdxB);
  const hi = Math.max(rowIdxA, rowIdxB);

  for (let i = lo; i <= hi; i++) {
    if (!diffLines[i].startsWith('+') && !diffLines[i].startsWith('-')) return null;
  }

  let oldLineNum = 0;
  let newLineNum = 0;
  let oldStart: number | null = null;
  let oldEnd = 0;
  let newStart: number | null = null;
  let newEnd = 0;

  for (let i = 0; i <= hi; i++) {
    const line = diffLines[i];
    if (line.startsWith('@@')) {
      const match = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)/);
      if (match) {
        oldLineNum = parseInt(match[1]) - 1;
        newLineNum = parseInt(match[2]) - 1;
      }
      continue;
    }

    if (line.startsWith('+')) {
      newLineNum++;
      if (i >= lo) {
        if (newStart === null) newStart = newLineNum;
        newEnd = newLineNum;
      }
    } else if (line.startsWith('-')) {
      oldLineNum++;
      if (i >= lo) {
        if (oldStart === null) oldStart = oldLineNum;
        oldEnd = oldLineNum;
      }
    } else {
      oldLineNum++;
      newLineNum++;
    }
  }

  if (oldStart === null || newStart === null) return null;
  return { oldStart, oldEnd, newStart, newEnd };
};

export const isMarkdownFile = (path: string) => {
  const ext = path.split('.').pop()?.toLowerCase();
  return ext === 'md' || ext === 'markdown';
};

// Extract full file content from diff for markdown preview
export const getFileContentFromDiff = (diffContent: string, filePath: string): string => {
  const lines = parseFileDiff(diffContent, filePath);
  const contentLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith('@@')) continue;
    if (line.startsWith('-')) continue; // Skip deleted lines
    if (line.startsWith('+')) {
      contentLines.push(line.slice(1)); // Add new lines without +
    } else if (line.startsWith(' ')) {
      contentLines.push(line.slice(1)); // Context lines have leading space
    } else {
      contentLines.push(line); // Empty lines or other
    }
  }
  return contentLines.join('\n');
};

// Namespaces a hunk's expanded-context cache entry (in page.tsx's
// expandedContext/loadingContext) by the commit whose diff is on screen.
// Without the commit in the key, `path:hunk:direction` collides across views:
// a hunk expanded while viewing commit A would keep showing A's surrounding
// lines after switching to commit B, whose diff has an entirely different
// hunk 0. `null` is the cumulative (base...head) diff, which is its own view.
export const contextCacheKey = (
  commitSha: string | null,
  filePath: string,
  hunkIndex: number,
  direction: 'up' | 'down',
): string => `${commitSha ?? 'all'}:${filePath}:${hunkIndex}:${direction}`;

// Same scoping for a whole file's line count (page.tsx's fileLineCounts),
// which is likewise a fact about one revision of one file.
export const contextFileKey = (commitSha: string | null, filePath: string): string =>
  `${commitSha ?? 'all'}:${filePath}`;

// The new-side lines one hunk covers, inclusive. `newEnd` is one *below*
// `newStart` for a hunk that adds nothing on the new side (a pure deletion,
// `+n,0`), which reads correctly as "covers no new-side lines".
export interface HunkRange {
  newStart: number;
  newEnd: number;
}

// Every hunk's new-side extent, in order, so a hunk can be bounded by its
// neighbours: the gap above hunk i ends where hunk i-1 stops, and the gap
// below it starts where hunk i+1 begins. Without those bounds, expanding
// context runs straight through the adjacent hunk and re-renders lines the
// diff is already showing a few rows up. A missing count means 1 (`@@ -1 +1
// @@`); an explicit 0 means the hunk touches no lines on that side, and git
// reports the start as the line before the insertion point.
export const parseHunkRanges = (diffLines: string[]): HunkRange[] => {
  const ranges: HunkRange[] = [];
  for (const line of diffLines) {
    const match = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (!match) continue;
    const newStart = parseInt(match[1], 10);
    const newCount = match[2] === undefined ? 1 : parseInt(match[2], 10);
    ranges.push({ newStart, newEnd: newStart + newCount - 1 });
  }
  return ranges;
};

// How many unseen lines sit between hunk `hunkIndex` and whatever is above it
// - the previous hunk, or the top of the file - discounting the ones already
// expanded into that gap. Zero means there is nothing left to show, so the
// expand-up control has no work to do and shouldn't be rendered.
export const linesAvailableAbove = (
  hunkRanges: HunkRange[],
  hunkIndex: number,
  expandedCount: number,
): number => {
  const hunk = hunkRanges[hunkIndex];
  if (!hunk) return 0;
  const floor = hunkIndex > 0 ? hunkRanges[hunkIndex - 1].newEnd : 0;
  return Math.max(0, hunk.newStart - 1 - expandedCount - floor);
};

// The mirror of linesAvailableAbove, bounded below by the next hunk or by the
// end of the file. `totalLines` is null until some context response has
// reported it (see fetchContext), and the last hunk's control stays visible
// while it's unknown rather than hiding something that may well be expandable.
export const linesAvailableBelow = (
  hunkRanges: HunkRange[],
  hunkIndex: number,
  expandedCount: number,
  totalLines: number | null,
): number => {
  const hunk = hunkRanges[hunkIndex];
  if (!hunk) return 0;
  const next = hunkRanges[hunkIndex + 1];
  const ceiling = next ? next.newStart - 1 : totalLines;
  if (ceiling === null) return Infinity;
  return Math.max(0, ceiling - hunk.newEnd - expandedCount);
};

// The diff on screen decides which revision of the file the surrounding
// context has to come from: a single commit's diff is `sha^..sha`, so its line
// numbers index the file at `sha`, and expanding from any later revision
// (which is what the API falls back to - see its `commit` param defaulting to
// head_commit) splices in text the commit never contained. `null` means the
// cumulative base...head view, whose line numbers do index head.
export const buildContextUrl = (
  prId: string,
  filePath: string,
  startLine: number,
  endLine: number,
  commitSha: string | null,
): string => {
  const params = new URLSearchParams({
    file: filePath,
    start: String(startLine),
    end: String(endLine),
  });
  if (commitSha) params.set('commit', commitSha);
  return `/api/prs/${prId}/context?${params.toString()}`;
};

// A renamed file's new path for display after its old one, as GitHub shows
// it: the folders at the start of both paths are replaced by "…/", except
// the last of them.
export const shortenRenamedPath = (oldPath: string, newPath: string): string => {
  const oldParts = oldPath.split('/');
  const newParts = newPath.split('/');
  let shared = 0;
  while (
    shared < oldParts.length - 1 &&
    shared < newParts.length - 1 &&
    oldParts[shared] === newParts[shared]
  ) {
    shared++;
  }
  return shared < 2 ? newPath : `…/${newParts.slice(shared - 1).join('/')}`;
};

// A link VS Code's URL handler opens straight to a file on disk, so no
// server-side launcher is needed. It points into the PR's checkout, i.e. the
// working tree rather than any one commit, so `line` is only a starting point
// when the diff on screen is older than head. Segments are encoded one by one
// so a `#` or `?` in a file name can't end the path early.
export const vscodeFileUrl = (repoPath: string, filePath: string, line: number): string => {
  const path = `${repoPath.replace(/\/+$/, '')}/${filePath}`;
  return `vscode://file${path.split('/').map(encodeURIComponent).join('/')}:${line}`;
};

// The DOM id a comment thread on the Files tab carries, so a link can name it
// in its fragment.
export const commentAnchorId = (commentUuid: string): string => `comment-${commentUuid}`;

// Where a comment lives on the Files tab: the commit it was made against (so
// the diff matches what the commenter saw), plus a fragment naming the
// thread. A real URL rather than a click handler, so it can be opened in a
// new tab or shared; the page reads the fragment back with
// commentUuidFromHash when it loads.
export const commentHref = (
  prId: string,
  commentUuid: string,
  commitSha: string | null,
): string => {
  const query = commitSha ? `?commit=${encodeURIComponent(commitSha)}` : '';
  return `/prs/${prId}${query}#${commentAnchorId(commentUuid)}`;
};

export const commentUuidFromHash = (hash: string): string | null => {
  const prefix = `#${commentAnchorId('')}`;
  return hash.startsWith(prefix) && hash.length > prefix.length
    ? decodeURIComponent(hash.slice(prefix.length))
    : null;
};

// A commit's whole message - subject, then body if it has one - as the
// commit message panel shows it and a suggestion on it replaces it.
export const commitFullMessage = (commit: CommitInfo): string =>
  commit.body.trim() ? `${commit.message}\n\n${commit.body.trim()}` : commit.message;

// Whether a suggested change has anything to replace: the lines of a
// commit message, or the added side of a line comment. A removed line (an
// old-side comment) no longer exists in the file, and a review summary
// isn't anchored to anything.
export const canSuggestOn = (comment: Comment): boolean =>
  comment.target_type === CommentTargetType.CommitMessage ||
  (comment.target_type === CommentTargetType.Line && comment.line_type !== LineType.Old);

// The commits on either side of the selected one, for the commit selector's
// previous and next buttons and the "u" and "i" keys. `commits` is
// oldest-first (see lib/git.ts listCommits). A one-commit PR has no "All
// commits" view distinct from that commit's own diff (see page.tsx's
// soleCommit), so its commit counts as selected even when selectedCommit is
// null. In the "All commits" view, `index` is -1 and both sides are null.
export const commitNeighbours = <T extends { sha: string }>(
  commits: T[],
  selectedCommit: string | null,
): { index: number; previous: T | null; next: T | null } => {
  const index = selectedCommit
    ? commits.findIndex((c) => c.sha === selectedCommit)
    : commits.length === 1
      ? 0
      : -1;
  return {
    index,
    previous: index > 0 ? commits[index - 1] : null,
    next: index >= 0 && index < commits.length - 1 ? commits[index + 1] : null,
  };
};

// The URL of a PR's tab, with the commit selected when there is one. The
// Files tab is the PR's own URL.
export const prTabHref = (uuid: string, tab: PRViewTab, commit: string | null): string =>
  `/prs/${uuid}${tab === 'files' ? '' : `/${tab}`}${buildQuery({ commit })}`;
