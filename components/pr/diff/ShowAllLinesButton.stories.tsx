import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import ShowAllLinesButton from './ShowAllLinesButton';

const meta = {
  component: ShowAllLinesButton,
  decorators: [
    (Story) => (
      <div className="file-diff">
        <Story />
      </div>
    ),
  ],
  args: { total: 412, hidden: 112, onClick: fn() },
} satisfies Meta<typeof ShowAllLinesButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
