import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import ReviewedToggle from './ReviewedToggle';
import { ReviewedVia } from '@/lib/enum';

const meta = {
  component: ReviewedToggle,
  args: { isReviewed: false, onToggle: fn(), subject: 'file' },
} satisfies Meta<typeof ReviewedToggle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FileNotReviewed: Story = {};

export const FileReviewed: Story = {
  args: { isReviewed: true },
};

export const ReviewedViaPreview: Story = {
  args: { isReviewed: true, via: ReviewedVia.Preview },
};

export const ReviewedViaCommits: Story = {
  args: { isReviewed: true, via: ReviewedVia.Commits },
};

// Every change of the file is marked reviewed: labelled like a marked file.
export const ReviewedViaChanges: Story = {
  args: { isReviewed: true, via: ReviewedVia.Changes },
};

export const MessageNotReviewed: Story = {
  args: { subject: 'message' },
};

export const MessageReviewed: Story = {
  args: { subject: 'message', isReviewed: true },
};
