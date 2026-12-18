import { Check } from 'lucide-react';

import { VIA_TITLES } from '@/app/prs/[id]/utils';
import ToggleButton from '@/components/shared/ui/ToggleButton';
import { ReviewedVia } from '@/lib/enum';

interface ReviewedToggleProps {
  isReviewed: boolean;
  // Set when the mark follows from the autosquash preview or its commits
  // rather than being made here - see ReviewedMark.via.
  via?: ReviewedVia;
  onToggle: () => void;
  // What is marked: a file, or a commit's message on its own.
  subject: 'file' | 'message';
}

const TEXT = {
  file: {
    reviewed: 'Reviewed',
    mark: 'Mark reviewed',
    reviewedTitle: 'Marked reviewed',
    markTitle: 'Mark this file as reviewed',
  },
  message: {
    reviewed: 'Message reviewed',
    mark: 'Mark message reviewed',
    reviewedTitle: 'Marked reviewed - this commit message, on its own',
    markTitle: "Mark this commit's message reviewed, without its files",
  },
};

// The "Mark reviewed" button on a file card or a commit message.
export default function ReviewedToggle({
  isReviewed,
  via,
  onToggle,
  subject,
}: ReviewedToggleProps) {
  const text = TEXT[subject];
  return (
    <ToggleButton
      active={isReviewed}
      onClick={onToggle}
      stopPropagation
      icon={<Check size={14} />}
      labels={[text.mark, text.reviewed]}
      title={isReviewed ? (via ? VIA_TITLES[via] : text.reviewedTitle) : text.markTitle}
    >
      {/* A file whose every change is marked is shown the same as a marked
          file; the tooltips of the other derived marks show where they come
          from. */}
      {isReviewed
        ? via && via !== ReviewedVia.Changes
          ? `${text.reviewed} (via ${via})`
          : text.reviewed
        : text.mark}
    </ToggleButton>
  );
}
