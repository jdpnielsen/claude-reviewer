import { Badge, Button, Group, Text } from '@mantine/core';
import { Code, ExternalLink, Eye } from 'lucide-react';

import ReviewedToggle from '../ReviewedToggle';
import type { FileInfo, ReviewedVia } from '@/app/prs/[id]/types';
import DisclosureRow from '@/components/shared/ui/DisclosureRow';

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
      <DisclosureRow
        className="file-header-left"
        expanded={isExpanded}
        onToggle={onToggle}
        chevronSize={16}
      >
        <Text span ff="monospace" fz="sm" className="file-header-path">
          {file.path}
        </Text>
        <Badge size="sm" variant="default" radius="sm" tt="none" fw={400} c="dimmed">
          {file.changeType}
        </Badge>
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
