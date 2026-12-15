import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { pr } from '../../../.storybook/fixtures';
import MarkdownContent from './MarkdownContent';

const meta = {
  component: MarkdownContent,
  args: { children: pr.description },
} satisfies Meta<typeof MarkdownContent>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Description: Story = {};

export const CodeAndTable: Story = {
  args: {
    children: [
      '## Usage',
      '',
      '```ts',
      "import { discounted } from './discount';",
      '',
      'discounted(items, 10);',
      '```',
      '',
      '| Function | Rounds |',
      '| --- | --- |',
      '| `orderTotal()` | to cents |',
      '| `discounted()` | no |',
      '',
      '- [x] Tests',
      '- [ ] Docs',
      '',
      'See the [README](https://github.com/example/shop#readme).',
    ].join('\n'),
  },
};

export const GitHubRefs: Story = {
  args: {
    githubRefs: true,
    children: [
      'Follows up on https://github.com/example/shop/pull/12 and',
      'https://github.com/example/shop/commit/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.',
      '',
      'Reverts bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.',
    ].join('\n'),
  },
};
