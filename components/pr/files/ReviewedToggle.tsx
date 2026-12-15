import { Check } from 'lucide-react';

import type { ReviewedVia } from '@/app/prs/[id]/types';
import { VIA_TITLES } from '@/app/prs/[id]/utils';
import ToggleButton from '@/components/shared/ui/ToggleButton';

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
      title={
        isReviewed
          ? via
            ? `${VIA_TITLES[via]} - unmarking unmarks it there too`
            : text.reviewedTitle
          : text.markTitle
      }
    >
      {isReviewed ? (via ? `${text.reviewed} (via ${via})` : text.reviewed) : text.mark}
    </ToggleButton>
  );
}
