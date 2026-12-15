import { RESOLUTION_MODE_LABELS } from './ResolutionModeSelect';
import { CommentResolutionMode } from '@/lib/enum';

// How a comment asks to be handled, when that's anything but the default
// "Just fix it" - which renders nothing.
export default function ResolutionModeBadge({
  mode,
  as: Tag = 'span',
}: {
  mode: CommentResolutionMode;
  as?: 'span' | 'div';
}) {
  if (mode === CommentResolutionMode.Fix) return null;
  return (
    <Tag className={`resolution-mode-badge resolution-mode-${mode}`}>
      {RESOLUTION_MODE_LABELS[mode]}
    </Tag>
  );
}
