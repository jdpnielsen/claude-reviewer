// GitHub-style display for references in comment markdown, the way github.com
// renders them in a PR thread - mostly for comments mirrored from GitHub
// (`claude-reviewer mirror`), and replies an agent writes back to them, which
// are full of commit, compare and discussion links:
//
//   https://github.com/o/r/commit/1f9cde2f06...      -> 1f9cde2
//   https://github.com/o/r/pull/7/commits/1f9cde2... -> 1f9cde2
//   https://github.com/o/r/compare/1605137420...b92e -> 1605137...b92ea62
//   https://github.com/o/r/pull/7                    -> #7
//   https://github.com/o/r/pull/7#discussion_r123    -> #7 (comment)
//   bare 40-hex SHA in prose                         -> 1f9cde2
//
// Only a bare URL (GFM autolink, where the link text is the URL itself) is
// shortened: a markdown link's own text, like [1f9cde2](...), is what its
// author chose. Shortened text gets the full URL/SHA as its title.
//
// Given a `resolveRef` function, it also links references in prose, such as a
// short SHA of one of the PR's commits, a claude-reviewer PR or comment id, or
// #7 (see makeRefResolver in app/prs/[id]/ref-resolver.ts).

import { shortSha } from './short-sha';

// The subset of mdast this touches - enough to walk and rewrite the tree
// without depending on @types/mdast, which react-markdown only pulls in
// transitively.
type MdNode = {
  type: string;
  value?: string;
  url?: string;
  title?: string;
  children?: MdNode[];
  data?: { hName?: string; hProperties?: Record<string, string> };
};

const SHA = /^[0-9a-f]{40}$/;
const shortRef = (ref: string) => (/^[0-9a-f]{7,40}$/.test(ref) ? shortSha(ref) : ref);

const FRAGMENT_LABELS: Array<[RegExp, string]> = [
  [/^#(discussion_r|issuecomment-)\d+$/, 'comment'],
  [/^#pullrequestreview-\d+$/, 'review'],
];

export interface GitHubRef {
  text: string;
  // Rendered as code, the way GitHub sets a commit reference in monospace.
  code: boolean;
}

// The short form GitHub shows for a URL, or null to leave it as-is.
export function shortenGitHubUrl(href: string): GitHubRef | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.hostname !== 'github.com') return null;
  // ['', owner, repo, kind, ...rest]
  const [, owner, repo, kind, ...rest] = url.pathname.replace(/\/$/, '').split('/');
  if (!owner || !repo || !kind) return null;

  if (kind === 'commit' && rest.length === 1 && SHA.test(rest[0])) {
    return { text: shortRef(rest[0]), code: true };
  }
  if (kind === 'pull' && rest.length === 3 && rest[1] === 'commits' && SHA.test(rest[2])) {
    return { text: shortRef(rest[2]), code: true };
  }
  if (kind === 'compare' && rest.length >= 1) {
    const match = /^(.+?)(\.{2,3})(.+)$/.exec(decodeURIComponent(rest.join('/')));
    if (!match) return null;
    return { text: `${shortRef(match[1])}${match[2]}${shortRef(match[3])}`, code: true };
  }
  if ((kind === 'pull' || kind === 'issues') && rest.length === 1 && /^\d+$/.test(rest[0])) {
    if (!url.hash) return { text: `#${rest[0]}`, code: false };
    const label = FRAGMENT_LABELS.find(([re]) => re.test(url.hash))?.[1];
    return label ? { text: `#${rest[0]} (${label})`, code: false } : null;
  }
  return null;
}

function refNode(ref: GitHubRef, title: string): MdNode {
  return {
    type: ref.code ? 'inlineCode' : 'text',
    value: ref.text,
    data: ref.code ? { hProperties: { title } } : undefined,
  };
}

// A reference in prose: a GitHub issue or PR number, with or without its
// repo (#7, o/r#7), or a run of 7-40 lowercase letters and digits, which can
// be a commit SHA or a claude-reviewer PR, comment or reply id. The
// lookarounds keep it to whole words: not part of a path, an identifier or an
// HTML entity.
const REF = /(?<![\w/#&.@-])((?:[\w.-]+\/[\w.-]+)?#\d+|[0-9a-z]{7,40})(?![\w/@-])/;

// A link for a reference `resolveRef` resolves.
function linkNode(ref: ResolvedRef): MdNode {
  return {
    type: 'link',
    url: ref.href,
    title: ref.title,
    children: [
      { type: ref.code ? 'inlineCode' : 'text', value: ref.text },
      // "→ d4a9bc1" after a rewritten commit's SHA, in a span with the
      // ref-rewritten-as class (see globals.css).
      ...(ref.rewrittenAs
        ? [
            {
              type: 'emphasis',
              data: { hName: 'span', hProperties: { className: 'ref-rewritten-as' } },
              children: [
                { type: 'text', value: '→ ' },
                { type: 'inlineCode', value: ref.rewrittenAs },
              ],
            },
          ]
        : []),
    ],
    data: ref.commentUuid ? { hProperties: { 'data-comment-uuid': ref.commentUuid } } : undefined,
  };
}

// A text node with its references split out: a resolved one as a link, an
// unresolved full SHA as a short code span, anything else left as text.
function splitRefs(node: MdNode, resolveRef: RefResolver | undefined): MdNode[] {
  const parts = (node.value ?? '').split(new RegExp(REF.source, 'g'));
  if (parts.length === 1) return [node];
  const nodes: MdNode[] = [];
  const pushText = (value: string) => {
    const last = nodes.at(-1);
    if (last?.type === 'text') last.value += value;
    else if (value) nodes.push({ type: 'text', value });
  };
  parts.forEach((part, i) => {
    if (i % 2 === 0) return pushText(part);
    const resolved = resolveRef?.(part);
    if (resolved) nodes.push(linkNode(resolved));
    else if (SHA.test(part)) nodes.push(refNode({ text: shortRef(part), code: true }, part));
    else pushText(part);
  });
  return nodes;
}

function transform(node: MdNode, resolveRef: RefResolver | undefined): void {
  if (!node.children) return;
  node.children = node.children.flatMap((child) => {
    if (child.type === 'link') {
      const [only] = child.children ?? [];
      const isBare =
        child.children?.length === 1 && only.type === 'text' && only.value === child.url;
      const ref = isBare && child.url ? shortenGitHubUrl(child.url) : null;
      if (ref && child.url) child.children = [refNode(ref, child.url)];
      return [child]; // never split references inside a link's own text
    }
    if (child.type === 'text') return splitRefs(child, resolveRef);
    if (child.type === 'inlineCode') {
      // `8bcc899a1`: a code span that is a whole reference, set as code the
      // way its author wrote it.
      const resolved = resolveRef?.(child.value ?? '');
      return resolved ? [linkNode({ ...resolved, code: true })] : [child];
    }
    transform(child, resolveRef);
    return [child];
  });
}

export type ResolvedRef = {
  href: string;
  text: string;
  // Rendered as code, the way GitHub sets a commit reference in monospace.
  code: boolean;
  title?: string;
  // The comment thread the link opens, when it is on the page that renders
  // it: a plain click scrolls to it (see MarkdownLink).
  commentUuid?: string;
  // The short SHA of the commit that the referenced commit was rewritten as,
  // shown after `text`.
  rewrittenAs?: string;
};

// The link for a reference found in prose, or null to leave it as written.
export type RefResolver = (ref: string) => ResolvedRef | null;

// remark plugin: <ReactMarkdown remarkPlugins={[remarkGfm, [remarkGitHubRefs, { resolveRef }]]}>.
// Must run after remark-gfm, whose autolinks are what it shortens. Without
// `resolveRef` it links nothing itself, and only shortens full SHAs.
export default function remarkGitHubRefs(options: { resolveRef?: RefResolver } = {}) {
  return (tree: MdNode) => transform(tree, options.resolveRef);
}

// The GitHub repo ("owner/name") a git remote URL points at, or null for any
// other host: git@github.com:o/r.git, ssh://git@github.com/o/r.git,
// https://github.com/o/r(.git).
export function parseGitHubRemote(url: string): string | null {
  const match =
    /^(?:git@github\.com:|(?:ssh|https?|git):\/\/(?:[^@/]+@)?github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(
      url.trim(),
    );
  return match ? match[1] : null;
}

// The distinct words in `texts` that match `pattern` in full.
function wordsMatching(texts: string[], pattern: string): string[] {
  const words = new Set<string>();
  const re = new RegExp(`(?<![\\w/#&.@-])(${pattern})(?![\\w/@-])`, 'g');
  for (const text of texts) {
    for (const match of text.matchAll(re)) words.add(match[1]);
  }
  return [...words];
}

// The words in `texts` that could be a claude-reviewer PR, comment or reply
// id (see generateUuid in lib/database.ts), for looking up which ones are.
export const idCandidates = (texts: string[]) => wordsMatching(texts, '[0-9a-z]{8}');

// The words in `texts` that could be a commit SHA, for looking up which ones
// are.
export const shaCandidates = (texts: string[]) => wordsMatching(texts, '[0-9a-f]{7,40}');
