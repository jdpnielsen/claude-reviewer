import { Badge } from '@mantine/core';

import { RESOLUTION_MODE_LABELS } from './ResolutionModeSelect';
import { CommentResolutionMode } from '@/lib/enum';

const COLORS: Record<CommentResolutionMode, string> = {
  [CommentResolutionMode.Fix]: 'gray',
  [CommentResolutionMode.Discuss]: 'blue',
  [CommentResolutionMode.FixIfAgreed]: 'yellow',
};

// How a comment asks to be handled, when that's anything but the default
// "Just fix it" - which renders nothing. As a div, the badge sits on its own
// row above the comment.
export default function ResolutionModeBadge({
  mode,
  as: Tag = 'span',
}: {
  mode: CommentResolutionMode;
  as?: 'span' | 'div';
}) {
  if (mode === CommentResolutionMode.Fix) return null;
  return (
    <Badge
      component={Tag}
      variant="light"
      color={COLORS[mode]}
      radius="xl"
      tt="none"
      fw={500}
      {...(Tag === 'div' && { display: 'flex', w: 'fit-content', mb: 'xs' })}
    >
      {RESOLUTION_MODE_LABELS[mode]}
    </Badge>
  );
}
