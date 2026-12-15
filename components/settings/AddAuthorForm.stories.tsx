import { Container } from '@mantine/core';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import AddAuthorForm from './AddAuthorForm';

const meta = {
  component: AddAuthorForm,
  decorators: [
    (Story) => (
      <Container size={900} my="xl">
        <Story />
      </Container>
    ),
  ],
} satisfies Meta<typeof AddAuthorForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
