import SyntaxLine from '../SyntaxLine';

// An unchanged line fetched around a hunk by an ExpandContextButton.
export default function ContextLine({
  lineNum,
  code,
  language,
}: {
  lineNum: number;
  code: string;
  language: string;
}) {
  return (
    <div className="diff-line line-ctx expanded-context">
      <span className="line-num line-num-old line-ctx">{lineNum}</span>
      <span className="line-num line-num-new line-ctx">{lineNum}</span>
      <span className="line-indicator line-ctx"> </span>
      <span className="line-content line-ctx">
        <SyntaxLine code={code} language={language} />
      </span>
    </div>
  );
}
