import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { commits, pr } from '../../../.storybook/fixtures';
import MarkdownContent from './MarkdownContent';
import { RefLinksContext } from './RefLinksContext';
import { makeRefResolver } from '@/app/prs/[id]/ref-resolver';
import { PullRequestStatus } from '@/lib/enum';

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

// References the PR page links: a short SHA of one of the PR's commits, a
// claude-reviewer PR id and a GitHub PR number.
export const LinkedRefs: Story = {
  args: {
    githubRefs: true,
    children: `Added ${commits[0].sha.slice(0, 9)} after \`stackpr1\`, as #12 asked.`,
  },
  decorators: [
    (Story) => (
      <RefLinksContext
        value={{
          resolveRef: makeRefResolver({
            prId: pr.uuid,
            commits,
            linkedRefs: {
              prs: [
                {
                  uuid: 'stackpr1',
                  title: 'Add LineItem model',
                  status: PullRequestStatus.Pending,
                },
              ],
              comments: [],
              relocatedCommits: {},
            },
            githubRepo: 'example/shop',
          }),
          onJumpToComment: () => {},
        }}
      >
        <Story />
      </RefLinksContext>
    ),
  ],
};
