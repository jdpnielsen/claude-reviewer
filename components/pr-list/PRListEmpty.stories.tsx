import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import PRListEmpty from './PRListEmpty';

const meta = { component: PRListEmpty } satisfies Meta<typeof PRListEmpty>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Filtered: Story = { args: { filtered: true } };
