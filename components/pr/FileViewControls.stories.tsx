import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import FileViewControls from './FileViewControls';

const meta = {
  component: FileViewControls,
  args: { onExpandAll: fn(), onCollapseAll: fn(), canExpand: true },
} satisfies Meta<typeof FileViewControls>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SomeCollapsed: Story = {};

export const AllExpanded: Story = {
  args: { canExpand: false },
};
