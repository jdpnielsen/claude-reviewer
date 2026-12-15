import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import MarkdownEditor from './MarkdownEditor';

const meta = {
  component: MarkdownEditor,
  args: {
    initialValue:
      'Adds `orderTotal()` and applies percentage discounts.\n\n- Rounds to cents\n- Rejects negative quantities\n\nFixes #12',
    subject: 'the description',
    onSave: fn(async () => {}),
    onCancel: fn(),
  },
} satisfies Meta<typeof MarkdownEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithText: Story = {};

export const Empty: Story = {
  args: { initialValue: '' },
};

export const CustomPlaceholder: Story = {
  args: { initialValue: '', placeholder: 'Describe what this PR changes…' },
};

// Save rejects, so clicking Save shows the error under the textarea.
export const SaveFails: Story = {
  args: {
    onSave: fn(async () => {
      throw new Error('PR not found');
    }),
  },
};

// Save never settles, so clicking Save leaves the editor in its saving state.
export const SlowSave: Story = {
  args: { onSave: fn(() => new Promise<void>(() => {})) },
};
