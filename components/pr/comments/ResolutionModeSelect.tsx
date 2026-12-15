'use client';

import { Select } from '@mantine/core';
import type { Dispatch, SetStateAction } from 'react';

import { CommentResolutionMode } from '@/lib/enum';

interface ResolutionModeSelectProps {
  value: CommentResolutionMode;
  onChange: Dispatch<SetStateAction<CommentResolutionMode>>;
}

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
