'use client';

import { Select } from '@mantine/core';

import { CommentResolutionMode } from '@/lib/enum';

type ResolutionModeSelectProps = {
  value: CommentResolutionMode;
  onChange: (mode: CommentResolutionMode) => void;
};

export const RESOLUTION_MODE_LABELS: Record<CommentResolutionMode, string> = {
  [CommentResolutionMode.Fix]: 'Just fix it',
  [CommentResolutionMode.Discuss]: "Let's discuss",
  [CommentResolutionMode.FixIfAgreed]: 'Fix if you agree',
};

const OPTIONS = Object.values(CommentResolutionMode).map((mode) => ({
  value: mode,
  label: RESOLUTION_MODE_LABELS[mode],
}));

export default function ResolutionModeSelect({ value, onChange }: ResolutionModeSelectProps) {
  return (
    <Select
      size="xs"
      w={150}
      aria-label="Resolution mode"
      title="How should this comment be handled?"
      data={OPTIONS}
      value={value}
      onChange={(next) => next && onChange(next as CommentResolutionMode)}
      allowDeselect={false}
    />
  );
}
