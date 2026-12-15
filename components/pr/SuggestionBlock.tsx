import { CodeHighlight } from './CodeBlock';
import { getLanguage } from '@/app/prs/[id]/utils';

// A ```suggestion fence in a comment or reply, highlighted as the file's
// language.
export default function SuggestionBlock({
  lines,
  filePath,
}: {
  lines: string[];
  filePath: string;
}) {
  return (
    <div className="suggestion-block">
      <div className="suggestion-block-label">Suggested change</div>
      <CodeHighlight code={lines.join('\n')} language={getLanguage(filePath)} />
    </div>
  );
}
