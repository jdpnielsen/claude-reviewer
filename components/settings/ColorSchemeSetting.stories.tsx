import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import ColorSchemeSetting from './ColorSchemeSetting';

// The toolbar's color scheme control forces a scheme on every story, so the
// control here shows that scheme and its clicks change nothing.
const meta = {
  component: ColorSchemeSetting,
  decorators: [
    (Story) => (
      <div className="settings-page">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ColorSchemeSetting>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
