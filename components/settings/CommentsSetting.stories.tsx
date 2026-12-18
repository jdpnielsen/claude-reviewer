import { Container } from '@mantine/core';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import CommentsSetting from './CommentsSetting';

const meta = {
  component: CommentsSetting,
  decorators: [
    (Story) => (
      <Container size={900} my="xl">
        <Story />
      </Container>
    ),
  ],
} satisfies Meta<typeof CommentsSetting>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
