import type { KeyboardEvent, MouseEvent } from 'react';

import SyntaxLine from '../SyntaxLine';
import type { DiffRow } from '@/app/prs/[id]/diff-rows';

interface DiffLineProps {
  row: DiffRow;
  language: string;
  // 'selecting' for a row in the comment being drafted, 'commented' for one
  // in a saved comment's range.
  highlight: 'selecting' | 'commented' | null;
  // The gutter starts a comment on the row: a click, or a drag or
  // shift-click that extends a range.
  onGutterMouseDown: (e: MouseEvent) => void;
  onGutterMouseEnter: (e: MouseEvent) => void;
  onGutterKeyDown: (e: KeyboardEvent) => void;
}

const KIND_CLASS = { add: 'line-add', del: 'line-del', ctx: 'line-ctx', hunk: 'line-hunk' };
const HIGHLIGHT_CLASS = { selecting: 'line-selecting', commented: 'line-in-comment-range' };

// One added, removed or context line of a diff, with its line numbers.
export default function DiffLine({
  row,
  language,
  highlight,
  onGutterMouseDown,
  onGutterMouseEnter,
  onGutterKeyDown,
}: DiffLineProps) {
  const lineClasses = [KIND_CLASS[row.kind], highlight && HIGHLIGHT_CLASS[highlight]]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={`diff-line ${lineClasses}`}>
      <span
        className="line-gutter"
        role="button"
        tabIndex={0}
        onKeyDown={onGutterKeyDown}
        onMouseDown={onGutterMouseDown}
        onMouseEnter={onGutterMouseEnter}
      >
        <span className={`line-num line-num-old ${lineClasses}`}>{row.displayOld}</span>
        <span className={`line-num line-num-new ${lineClasses}`}>{row.displayNew}</span>
        <span className={`line-indicator ${lineClasses}`}>{row.indicator}</span>
      </span>
      <span className={`line-content ${lineClasses}`}>
        <SyntaxLine code={row.line.slice(1)} language={language} />
      </span>
    </div>
  );
}
