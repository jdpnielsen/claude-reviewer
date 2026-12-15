import { Highlight } from 'prism-react-renderer';

import { useSyntaxTheme } from '@/lib/syntax-theme';

// Component to render a syntax-highlighted line
export default function SyntaxLine({ code, language }: { code: string; language: string }) {
  const syntaxTheme = useSyntaxTheme();
  return (
    <Highlight theme={syntaxTheme} code={code} language={language}>
      {({ tokens, getTokenProps }) => (
        <span style={{ whiteSpace: 'pre' }}>
          {tokens[0]?.map((token, i) => (
            <span key={i} {...getTokenProps({ token })} />
          ))}
        </span>
      )}
    </Highlight>
  );
}
