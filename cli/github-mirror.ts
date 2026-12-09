// Turns GitHub REST API payloads into comments `claude-reviewer mirror` can
// copy into a local PR.
//
// This module doesn't call GitHub: the agent fetches with `gh api` and pipes
// the output in, so auth, pagination and the choice of repo/PR stay with
// `gh`. Accepts any mix of the three PR comment endpoints' items:
//
// - review comments   (repos/{o}/{r}/pulls/{n}/comments)  -> line comments/replies
// - reviews           (repos/{o}/{r}/pulls/{n}/reviews)   -> PR-level comments
// - issue comments    (repos/{o}/{r}/issues/{n}/comments) -> PR-level comments
//
// Every mirrored author is registered as "github:<login>", kind "agent" for a
// GitHub bot account (Copilot, CodeRabbit and the like), otherwise "human".
// The web UI and the CLI use that prefix (GITHUB_AUTHOR_PREFIX) to mark a
// comment copied from GitHub, whose replies belong on GitHub.

import { AuthorKind, LineType, ReviewAction } from '../lib/enum';
import { GITHUB_AUTHOR_PREFIX } from '../lib/mirrored-author';

// GitHub review states -> the local review_action a PR-level comment carries.
const REVIEW_ACTIONS: Record<string, ReviewAction> = {
  APPROVED: ReviewAction.Approve,
  CHANGES_REQUESTED: ReviewAction.RequestChanges,
  COMMENTED: ReviewAction.Comment,
};

/** Thrown for a payload `mirror` can't read: invalid JSON, a value that
 * isn't an object, or an object missing a required field. */
export class PayloadError extends Error {}

type GitHubObject = Record<string, unknown>;

/**
 * One GitHub comment, normalized. `kind` is "line" for a review comment on
 * the diff, "reply" for an answer in a review comment's thread, "pr" for a
 * review body or a conversation-tab comment.
 */
export interface MirrorItem {
  kind: 'line' | 'reply' | 'pr';
  sourceId: number;
  sourceUrl: string;
  /** "github:<login>" */
  author: string;
  authorKind: AuthorKind;
  body: string;
  createdAt: string;
  // "line" only
  path?: string;
  startLine?: number;
  endLine?: number;
  lineType: LineType;
  /** GitHub no longer places it on the current diff (`line` is null), so the
   * line numbers are from the commit it was written on, not ours. */
  outdated: boolean;
  /** "reply" only: the GitHub id of the thread's first comment. */
  inReplyTo?: number;
  /** "pr" only */
  reviewAction?: ReviewAction;
}

export interface Skipped {
  sourceUrl: string;
  reason: string;
}

/** The index just past the JSON value that starts at `start`. Only finds
 * the extent; JSON.parse validates the slice. */
function valueEnd(text: string, start: number): number {
  const first = text[start];
  if (first !== '{' && first !== '[' && first !== '"') {
    // A number, true, false or null: runs to the next delimiter.
    let pos = start;
    while (pos < text.length && !/[\s[\]{}",:]/.test(text[pos])) pos++;
    return pos === start ? start + 1 : pos;
  }
  let depth = 0;
  let inString = false;
  for (let pos = start; pos < text.length; pos++) {
    const ch = text[pos];
    if (inString) {
      if (ch === '\\') pos++;
      else if (ch === '"') {
        inString = false;
        if (depth === 0) return pos + 1;
      }
    } else if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      depth++;
    } else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) return pos + 1;
    }
  }
  return text.length;
}

/** The Python type name of a JSON value, for the "Expected JSON objects" error. */
function typeName(value: unknown): string {
  if (value === null) return 'NoneType';
  if (Array.isArray(value)) return 'list';
  if (typeof value === 'string') return 'str';
  if (typeof value === 'boolean') return 'bool';
  if (typeof value === 'number') return Number.isInteger(value) ? 'int' : 'float';
  return typeof value;
}

/**
 * Every object in `text`: one JSON value, or several back to back (what
 * `gh api --paginate` and `{ gh api ...; gh api ...; }` both print), each an
 * object or an array of objects.
 */
export function parsePayload(text: string): GitHubObject[] {
  const items: GitHubObject[] = [];
  let pos = 0;
  while (true) {
    while (pos < text.length && /\s/.test(text[pos])) pos++;
    if (pos >= text.length) return items;
    const end = valueEnd(text, pos);
    let value: unknown;
    try {
      value = JSON.parse(text.slice(pos, end));
    } catch (e) {
      throw new PayloadError(`${(e as Error).message} (char ${pos})`);
    }
    pos = end;
    for (const item of Array.isArray(value) ? value : [value]) {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        throw new PayloadError(`Expected JSON objects, got ${typeName(item)}`);
      }
      items.push(item as GitHubObject);
    }
  }
}

/** `obj[key]`, or a PayloadError named after the key, as Python's KeyError. */
function need<T>(obj: GitHubObject, key: string): T {
  if (!Object.hasOwn(obj, key)) throw new PayloadError(`'${key}'`);
  return obj[key] as T;
}

/** Python truthiness, for the fields the GitHub API leaves null, 0 or empty. */
function truthy(value: unknown): boolean {
  if (value === null || value === undefined || value === false || value === 0 || value === '') {
    return false;
  }
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return true;
}

/** The [name, kind] a GitHub user is registered as locally. */
export function githubAuthor(user: unknown): [string, AuthorKind] {
  if (!truthy(user)) {
    // A deleted account - GitHub shows these as "ghost".
    return [`${GITHUB_AUTHOR_PREFIX}ghost`, AuthorKind.Human];
  }
  const record = user as GitHubObject;
  const kind = record.type === 'Bot' ? AuthorKind.Agent : AuthorKind.Human;
  return [`${GITHUB_AUTHOR_PREFIX}${String(need(record, 'login'))}`, kind];
}

/** Normalize one API object, or return why it can't be mirrored. */
export function classify(obj: GitHubObject): MirrorItem | Skipped {
  const url = truthy(obj.html_url) ? String(obj.html_url) : String(obj.id ?? '?');
  const [author, authorKind] = githubAuthor(obj.user);
  const body = truthy(obj.body) ? String(obj.body) : '';
  const common = {
    sourceId: need<number>(obj, 'id'),
    sourceUrl: url,
    author,
    authorKind,
    body,
    lineType: LineType.New,
    outdated: false,
  };

  if ('diff_hunk' in obj) {
    // review comment
    const createdAt = need<string>(obj, 'created_at');
    if (truthy(obj.in_reply_to_id)) {
      return { ...common, kind: 'reply', createdAt, inReplyTo: obj.in_reply_to_id as number };
    }
    if (obj.subject_type === 'file') {
      return { sourceUrl: url, reason: "file-level comments aren't supported yet" };
    }
    let line = obj.line as number | null | undefined;
    let start = obj.start_line as number | null | undefined;
    const outdated = line == null;
    if (outdated) {
      line = obj.original_line as number | null | undefined;
      start = obj.original_start_line as number | null | undefined;
    }
    if (line == null) return { sourceUrl: url, reason: 'no line number' };
    return {
      ...common,
      kind: 'line',
      createdAt,
      path: need<string>(obj, 'path'),
      startLine: truthy(start) ? (start as number) : line,
      endLine: line,
      lineType: obj.side === 'LEFT' ? LineType.Old : LineType.New,
      outdated,
    };
  }

  if ('submitted_at' in obj && 'state' in obj) {
    // review
    const state = String(obj.state);
    if (!Object.hasOwn(REVIEW_ACTIONS, state)) {
      // PENDING (a draft) or DISMISSED
      return { sourceUrl: url, reason: `review state ${state}` };
    }
    // A plain "Comment" review with no body only wraps its line comments,
    // which are listed separately. An approval or changes-requested review
    // is mirrored on its own.
    if (state === 'COMMENTED' && !body.trim()) {
      return { sourceUrl: url, reason: 'empty review body' };
    }
    return {
      ...common,
      kind: 'pr',
      createdAt: need<string>(obj, 'submitted_at'),
      reviewAction: REVIEW_ACTIONS[state],
    };
  }

  if ('issue_url' in obj) {
    // conversation-tab comment
    return {
      ...common,
      kind: 'pr',
      createdAt: need<string>(obj, 'created_at'),
      reviewAction: ReviewAction.Comment,
    };
  }

  return { sourceUrl: url, reason: 'not a GitHub PR comment, review or review comment' };
}

function isSkipped(result: MirrorItem | Skipped): result is Skipped {
  return !('kind' in result);
}

/**
 * Classify everything, oldest first so a thread's first comment is always
 * mirrored before its replies. A comment listed twice (an endpoint fetched
 * twice) is kept once.
 */
export function plan(objects: GitHubObject[]): [MirrorItem[], Skipped[]] {
  const items = new Map<string, MirrorItem>();
  const skipped: Skipped[] = [];
  for (const obj of objects) {
    const result = classify(obj);
    if (isSkipped(result)) skipped.push(result);
    else if (!items.has(result.sourceUrl)) items.set(result.sourceUrl, result);
  }
  const sorted = [...items.values()].sort((a, b) =>
    a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0,
  );
  return [sorted, skipped];
}
