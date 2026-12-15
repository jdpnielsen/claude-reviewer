import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { AppHeader } from './AppHeader';

const meta = {
  component: AppHeader,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof AppHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OnPRList: Story = {
  parameters: { nextjs: { navigation: { pathname: '/' } } },
};

export const OnSettings: Story = {
  parameters: { nextjs: { navigation: { pathname: '/settings' } } },
};
