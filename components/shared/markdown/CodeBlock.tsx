import { Highlight } from 'prism-react-renderer';
import type { ReactNode } from 'react';

import { useSyntaxTheme } from '@/lib/syntax-theme';

// Shared syntax-highlighted code renderer, used both for markdown fenced
// code blocks (via CodeBlock below) and for standalone code display outside
// a markdown document (e.g. a comment's suggested-change block).
export function CodeHighlight({ code, language }: { code: string; language: string }) {
  const syntaxTheme = useSyntaxTheme();
  return (
    <Highlight theme={syntaxTheme} code={code} language={language || 'plaintext'}>
      {({ style, tokens, getLineProps, getTokenProps }) => (
        <pre
          style={{
            ...style,
            background: 'var(--gh-canvas-subtle)',
            padding: '16px',
            borderRadius: '6px',
            overflow: 'auto',
          }}
        >
          {tokens.map((line, i) => (
            <div key={i} {...getLineProps({ line })}>
              {line.map((token, key) => (
                <span key={key} {...getTokenProps({ token })} />
              ))}
            </div>
          ))}
        </pre>
      )}
    </Highlight>
  );
}

// Custom code block renderer for markdown with syntax highlighting
export default function CodeBlock({
  className,
  children,
  ...props
}: {
  className?: string;
  children?: ReactNode;
}) {
  const match = /language-(\w+)/.exec(className || '');
  const language = match ? match[1] : '';
  const code = String(children).replace(/\n$/, '');

  if (!className) {
    // Inline code
    return (
      <code className="inline-code" {...props}>
        {children}
      </code>
    );
  }

  return <CodeHighlight code={code} language={language} />;
}
