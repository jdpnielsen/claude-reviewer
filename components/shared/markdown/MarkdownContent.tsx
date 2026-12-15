import type { ComponentProps, Ref } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import CodeBlock from './CodeBlock';
import remarkGitHubRefs from '@/lib/github-refs';

// An absolute link leaves the app, so it opens in a new tab rather than
// replacing the review the reader is in the middle of.
function MarkdownLink({ href, children, ...props }: ComponentProps<'a'>) {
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
  // does (see lib/github-refs) - for review prose, not a previewed file,
  // whose SHAs and URLs should show as written.
  githubRefs?: boolean;
  // Exposed so a caller can measure the rendered body - CollapsibleDescription
  // compares its scroll height against its clamped height.
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div ref={ref} className={className ? `markdown-body ${className}` : 'markdown-body'}>
      <ReactMarkdown
        remarkPlugins={githubRefs ? [remarkGfm, remarkGitHubRefs] : [remarkGfm]}
        components={COMPONENTS}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
