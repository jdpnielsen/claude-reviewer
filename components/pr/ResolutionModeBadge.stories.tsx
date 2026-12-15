import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import ResolutionModeBadge from './ResolutionModeBadge';
import { CommentResolutionMode } from '@/lib/enum';

// CommentResolutionMode.Fix renders nothing, so it has no story.
const meta = {
  component: ResolutionModeBadge,
  args: { mode: CommentResolutionMode.Discuss },
} satisfies Meta<typeof ResolutionModeBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Discuss: Story = {};

export const FixIfAgreed: Story = {
  args: { mode: CommentResolutionMode.FixIfAgreed },
};

export const AsDiv: Story = {
  args: { as: 'div' },
};
