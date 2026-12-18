import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import ChangeReviewedToggle from './ChangeReviewedToggle';

const meta = {
  component: ChangeReviewedToggle,
  decorators: [
    // A change's first row, under the pointer unless the story's
    // `hovered` parameter is false.
    (Story, { parameters }) => (
      <div className="file-diff">
        <div className="diff-content">
          <div
            className={parameters.hovered === false ? 'change-row' : 'change-row change-hovered'}
          >
            <Story />
            <div className="diff-line" style={{ height: 20 }} />
          </div>
        </div>
      </div>
    ),
  ],
  args: { isReviewed: false, onToggle: fn() },
} satisfies Meta<typeof ChangeReviewedToggle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NotReviewed: Story = {};

export const Reviewed: Story = {
  args: { isReviewed: true },
};

// Reviewed, with the pointer elsewhere: only the check mark shows.
export const ReviewedAtRest: Story = {
  args: { isReviewed: true },
  parameters: { hovered: false },
};
