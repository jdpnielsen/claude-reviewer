import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import ExpandContextButton from './ExpandContextButton';

const meta = {
  component: ExpandContextButton,
  decorators: [
    (Story) => (
      <div className="file-diff">
        <div className="diff-content">
          <Story />
        </div>
      </div>
    ),
  ],
  args: { direction: 'up', step: 10, loading: false, onClick: fn() },
} satisfies Meta<typeof ExpandContextButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Up: Story = {};

export const Down: Story = {
  args: { direction: 'down', step: 4 },
};

export const Loading: Story = {
  args: { loading: true },
};
