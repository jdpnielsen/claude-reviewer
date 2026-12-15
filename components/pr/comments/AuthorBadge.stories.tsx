import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { AuthorKind } from '../../../lib/enum';
import AuthorBadge from './AuthorBadge';

const meta = {
  component: AuthorBadge,
  args: { comment: { author: 'Claude', author_kind: AuthorKind.Agent } },
} satisfies Meta<typeof AuthorBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Agent: Story = {};

export const GitHubWithLink: Story = {
  args: {
    comment: {
      author: 'github:octocat',
      author_kind: AuthorKind.Human,
      source_url: 'https://github.com/example/shop/pull/1#discussion_r1',
    },
  },
};

export const GitHubBot: Story = {
  args: {
    comment: { author: 'github:dependabot', author_kind: AuthorKind.Agent, source_url: null },
  },
};

// AuthorBadge returns null for the local reviewer's own comment, so the
// decorator adds a label to give the story something to render.
export const LocalReviewer: Story = {
  args: { comment: { author: 'You', author_kind: AuthorKind.Human } },
  decorators: [
    (Story) => (
      <div>
        <small>(renders nothing for the local reviewer)</small>
        <Story />
      </div>
    ),
  ],
};
