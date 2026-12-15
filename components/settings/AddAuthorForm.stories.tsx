import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import AddAuthorForm from './AddAuthorForm';

const meta = {
  component: AddAuthorForm,
  decorators: [
    (Story) => (
      <div className="settings-page">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AddAuthorForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
