import { Button } from '@mantine/core';

// The "Insert suggestion" button in a comment or reply form. With
// disabledReason, the button is disabled, and the reason is its tooltip.
export default function InsertSuggestionButton({
  onClick,
  disabledReason,
}: {
  onClick?: () => void;
  disabledReason?: string;
}) {
  const button = (
    <Button
      size="xs"
      variant="default"
      c={disabledReason ? undefined : 'var(--gh-accent-fg)'}
      onClick={onClick}
      disabled={disabledReason !== undefined}
    >
      Insert suggestion
    </Button>
  );
  // Wrapped in a span rather than putting title directly on the disabled
  // button - disabled elements don't reliably fire the hover needed to show
  // a native tooltip in every browser.
  return disabledReason !== undefined ? <span title={disabledReason}>{button}</span> : button;
}
