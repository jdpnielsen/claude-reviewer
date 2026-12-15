import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import LoadingBar from './LoadingBar';

const meta = {
  component: LoadingBar,
  args: { children: 'Loading commit bbbbbbb...' },
} satisfies Meta<typeof LoadingBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const AutosquashPreview: Story = {
  args: { children: 'Building the autosquash preview...' },
};
