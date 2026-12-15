import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { HeaderNav } from './HeaderNav';

const meta = {
  component: HeaderNav,
} satisfies Meta<typeof HeaderNav>;

export default meta;
type Story = StoryObj<typeof meta>;

const at = (pathname: string) => ({ nextjs: { navigation: { pathname } } });

export const PRs: Story = { parameters: at('/') };

export const PRPage: Story = { parameters: at('/prs/3f2b9c1e-7a4d-4e8b-9c2f-1d5e6a7b8c9d') };

export const Browse: Story = { parameters: at('/browse') };

export const Conversations: Story = { parameters: at('/browse/conversations') };

export const Settings: Story = { parameters: at('/settings') };
