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

// The subset of mdast this touches - enough to walk and rewrite the tree
// without depending on @types/mdast, which react-markdown only pulls in
// transitively.
interface MdNode {
  type: string;
  value?: string;
  url?: string;
  children?: MdNode[];
  data?: { hProperties?: Record<string, string> };
}

const SHA = /^[0-9a-f]{40}$/;
const shortSha = (ref: string) => (/^[0-9a-f]{7,40}$/.test(ref) ? ref.slice(0, 7) : ref);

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
    return { text: shortSha(rest[0]), code: true };
  }
  if (kind === 'pull' && rest.length === 3 && rest[1] === 'commits' && SHA.test(rest[2])) {
    return { text: shortSha(rest[2]), code: true };
  }
  if (kind === 'compare' && rest.length >= 1) {
    const match = /^(.+?)(\.{2,3})(.+)$/.exec(decodeURIComponent(rest.join('/')));
    if (!match) return null;
    return { text: `${shortSha(match[1])}${match[2]}${shortSha(match[3])}`, code: true };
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

// A text node with any bare full SHAs in it split out into short code spans.
function splitShas(node: MdNode): MdNode[] {
  const value = node.value ?? '';
  const parts = value.split(/\b([0-9a-f]{40})\b/);
  if (parts.length === 1) return [node];
  return parts
    .map((part, i) =>
      i % 2 === 1
        ? refNode({ text: shortSha(part), code: true }, part)
        : { type: 'text', value: part },
    )
    .filter((n) => n.type !== 'text' || n.value);
}

function transform(node: MdNode): void {
  if (!node.children) return;
  node.children = node.children.flatMap((child) => {
    if (child.type === 'link') {
      const [only] = child.children ?? [];
      const isBare =
        child.children?.length === 1 && only.type === 'text' && only.value === child.url;
      const ref = isBare && child.url ? shortenGitHubUrl(child.url) : null;
      if (ref && child.url) child.children = [refNode(ref, child.url)];
      return [child]; // never split SHAs inside a link's own text
    }
    if (child.type === 'text') return splitShas(child);
    transform(child);
    return [child];
  });
}

// remark plugin: <ReactMarkdown remarkPlugins={[remarkGfm, remarkGitHubRefs]}>.
// Must run after remark-gfm, whose autolinks are what it shortens.
export default function remarkGitHubRefs() {
  return (tree: MdNode) => transform(tree);
}
