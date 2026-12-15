import { ChevronDown, ChevronRight, Code, ExternalLink, Eye } from 'lucide-react';

import ReviewedToggle from '../ReviewedToggle';
import type { FileInfo, ReviewedVia } from '@/app/prs/[id]/types';

interface FileDiffHeaderProps {
  file: FileInfo;
  // A permission change such as 100644 → 100755, if the diff has one.
  modeChange: { from: string; to: string } | null;
  isExpanded: boolean;
  onToggle: () => void;
  // Set for a markdown file, whose card can switch to a rendered preview.
  preview: { active: boolean; onToggle: () => void } | null;
  // A vscode:// link to the file, or null when it can't be opened.
  editorUrl: string | null;
  isReviewed: boolean;
  reviewedVia?: ReviewedVia;
  onToggleReviewed: () => void;
}

// The top of a FileDiffCard: the path, which toggles the card, and its
// buttons.
export default function FileDiffHeader({
  file,
  modeChange,
  isExpanded,
  onToggle,
  preview,
  editorUrl,
  isReviewed,
  reviewedVia,
  onToggleReviewed,
}: FileDiffHeaderProps) {
  return (
    <div className="file-header">
      <div
        className="file-header-left"
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
          }
        }}
      >
        {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        <span className="file-path">{file.path}</span>
        <span className="file-badge">{file.changeType}</span>
        {modeChange && (
          <span className="file-mode-change" title="File mode changed">
            {modeChange.from} → {modeChange.to}
          </span>
        )}
      </div>
      {preview && isExpanded && (
        <button
          className={`preview-toggle ${preview.active ? 'active' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            preview.onToggle();
          }}
        >
          {preview.active ? <Code size={14} /> : <Eye size={14} />}
          {preview.active ? 'Raw' : 'Preview'}
        </button>
      )}
      {editorUrl && (
        <a className="open-in-editor" href={editorUrl} title="Open in VS Code, at the first change">
          <ExternalLink size={14} />
          Open
        </a>
      )}
      <ReviewedToggle
        subject="file"
        isReviewed={isReviewed}
        via={reviewedVia}
        onToggle={onToggleReviewed}
      />
    </div>
  );
}
