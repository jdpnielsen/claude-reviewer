import { Badge, Button, Group, Text, VisuallyHidden } from '@mantine/core';
import { Code, ExternalLink, Eye } from 'lucide-react';

import ReviewedToggle from '../ReviewedToggle';
import type { FileInfo } from '@/app/prs/[id]/types';
import { shortenRenamedPath } from '@/app/prs/[id]/utils';
import DisclosureRow from '@/components/shared/ui/DisclosureRow';
import type { ReviewedVia } from '@/lib/enum';

type FileDiffHeaderProps = {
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
};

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
  // A path too long for the row is cut in its directories (see
  // .file-header-path-dir), so the file name stays whole. A renamed file's
  // old path is shown first, and is truncated before the new one is.
  const shownPath = file.oldPath ? shortenRenamedPath(file.oldPath, file.path) : file.path;
  const slash = shownPath.lastIndexOf('/');
  const dir = slash > 0 ? shownPath.slice(0, slash) : '';
  const name = slash > 0 ? shownPath.slice(slash) : shownPath;
  return (
    <div className="file-header">
      <DisclosureRow
        className="file-header-left"
        expanded={isExpanded}
        onToggle={onToggle}
        chevronSize={16}
      >
        <Text
          span
          ff="monospace"
          fz="sm"
          className="file-header-path"
          title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
        >
          {file.oldPath && (
            <>
              <span className="file-header-path-old">{file.oldPath}</span>
              <span className="file-header-path-arrow" aria-hidden>
                →
              </span>
              <VisuallyHidden> renamed to </VisuallyHidden>
            </>
          )}
          <span className="file-header-path-new">
            {dir && <span className="file-header-path-dir">{dir}</span>}
            <span className="file-header-path-name">{name}</span>
          </span>
        </Text>
        <Badge size="sm" variant="default" radius="sm" tt="none" fw={400} c="dimmed">
          {file.changeType}
        </Badge>
        {file.generated && (
          <Badge
            size="sm"
            variant="default"
            radius="sm"
            tt="none"
            fw={400}
            c="dimmed"
            title="Marked linguist-generated in the repo's .gitattributes"
          >
            generated
          </Badge>
        )}
        {modeChange && (
          <Text span ff="monospace" fz="xs" c="dimmed" title="File mode changed">
            {modeChange.from} → {modeChange.to}
          </Text>
        )}
      </DisclosureRow>
      <Group gap="xs" wrap="nowrap" className="file-header-actions">
        {preview && isExpanded && (
          <Button
            {...BUTTON_PROPS}
            leftSection={preview.active ? <Code size={14} /> : <Eye size={14} />}
            onClick={(e) => {
              e.stopPropagation();
              preview.onToggle();
            }}
          >
            {preview.active ? 'Raw' : 'Preview'}
          </Button>
        )}
        {editorUrl && (
          <Button
            {...BUTTON_PROPS}
            component="a"
            href={editorUrl}
            title="Open in VS Code, at the first change"
            leftSection={<ExternalLink size={14} />}
          >
            Open
          </Button>
        )}
        <ReviewedToggle
          subject="file"
          isReviewed={isReviewed}
          via={reviewedVia}
          onToggle={onToggleReviewed}
        />
      </Group>
    </div>
  );
}

const BUTTON_PROPS = { size: 'xs', variant: 'default', c: 'dimmed' } as const;
