import { Text } from '@mantine/core';
import { modals } from '@mantine/modals';

interface ConfirmOptions {
  // Colors the Confirm button red, for an action that destroys something.
  danger?: boolean;
}

// Opens a Cancel/Confirm modal with `message` and resolves to whether
// Confirm was clicked. Cancel, Escape and a click outside the modal all
// resolve to false. Needs ModalsProvider, which MantineProviders adds.
export function confirm(message: string, { danger = false }: ConfirmOptions = {}) {
  return new Promise<boolean>((resolve) => {
    modals.openConfirmModal({
      children: <Text size="sm">{message}</Text>,
      labels: { confirm: 'Confirm', cancel: 'Cancel' },
      confirmProps: danger ? { color: 'red' } : undefined,
      centered: true,
      withCloseButton: false,
      // onConfirm runs before onClose, and a promise keeps the first value
      // it resolves to, so a confirmed modal stays true.
      onConfirm: () => resolve(true),
      onClose: () => resolve(false),
    });
  });
}
