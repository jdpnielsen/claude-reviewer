import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useEffect, useState } from 'react';

import { ConfirmProvider, useConfirm } from './ConfirmDialog';

interface ConfirmDemoProps {
  message: string;
  danger?: boolean;
}

// Opens the dialog on mount through useConfirm() (ConfirmProvider comes from
// the global decorator) and shows the last answer next to a button that opens
// it again.
function ConfirmDemo({ message, danger }: ConfirmDemoProps) {
  const confirm = useConfirm();
  const [answer, setAnswer] = useState<boolean | null>(null);

  useEffect(() => {
    void confirm(message, { danger }).then(setAnswer);
  }, [confirm, message, danger]);

  return (
    <div>
      <button type="button" onClick={() => void confirm(message, { danger }).then(setAnswer)}>
        Open dialog
      </button>
      {answer !== null && <p>Last answer: {answer ? 'Confirm' : 'Cancel'}</p>}
    </div>
  );
}

const meta = {
  component: ConfirmProvider,
  args: { children: null },
  render: () => <ConfirmDemo message="Delete this conversation?" />,
} satisfies Meta<typeof ConfirmProvider>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Normal: Story = {
  render: () => <ConfirmDemo message="Mark this PR as approved?" />,
};

export const Danger: Story = {
  render: () => <ConfirmDemo message="Delete this conversation and all its replies?" danger />,
};
