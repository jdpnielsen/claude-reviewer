import Link from 'next/link';
import { useContext, useMemo, type ComponentProps, type Ref } from 'react';
import ReactMarkdown, { type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import CodeBlock from './CodeBlock';
import { RefLinksContext } from './RefLinksContext';
import remarkGitHubRefs from '@/lib/github-refs';
import { isPlainLeftClick } from '@/lib/plain-click';

// An absolute link leaves the app, so it opens in a new tab rather than
// replacing the review the reader is in the middle of. A link within the app
// navigates client-side; one to a comment thread on this page (see
// remarkGitHubRefs) also scrolls to the thread on a plain click.
function MarkdownLink({ href, children, node: _node, ...props }: ComponentProps<'a'> & ExtraProps) {
  const refLinks = useContext(RefLinksContext);
  const commentUuid = (props as { 'data-comment-uuid'?: string })['data-comment-uuid'];
  if (href?.startsWith('/')) {
    return (
      <Link
        href={href}
        {...props}
        onClick={(e) => {
          if (commentUuid && isPlainLeftClick(e)) refLinks?.onJumpToComment(commentUuid);
        }}
      >
        {children}
      </Link>
    );
  }
  const external = href !== undefined && /^https?:\/\//.test(href);
  return (
    <a
      href={href}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      {...props}
    >
      {children}
    </a>
  );
}

const COMPONENTS = { code: CodeBlock, a: MarkdownLink };

// Shared markdown renderer for any author-written prose we display: markdown
// file previews in the diff, the PR description, and comments. Keeping one
// component means fenced code blocks get syntax highlighting everywhere, not
// just in previews.
export default function MarkdownContent({
  children,
  className,
  githubRefs = false,
  ref,
}: {
  children: string;
  className?: string;
  // Shorten GitHub commit/compare/PR URLs and bare SHAs the way github.com
  // does, and link the references RefLinksContext resolves (see
  // lib/github-refs) - for review prose, not a previewed file, whose SHAs
  // and URLs should show as written.
  githubRefs?: boolean;
  // Exposed so a caller can measure the rendered body - CollapsibleDescription
  // compares its scroll height against its clamped height.
  ref?: Ref<HTMLDivElement>;
}) {
  const refLinks = useContext(RefLinksContext);
  const resolveRef = refLinks?.resolveRef;
  const remarkPlugins = useMemo<ComponentProps<typeof ReactMarkdown>['remarkPlugins']>(
    () => (githubRefs ? [remarkGfm, [remarkGitHubRefs, { resolveRef }]] : [remarkGfm]),
    [githubRefs, resolveRef],
  );
  return (
    <div ref={ref} className={className ? `markdown-body ${className}` : 'markdown-body'}>
      <ReactMarkdown remarkPlugins={remarkPlugins} components={COMPONENTS}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
