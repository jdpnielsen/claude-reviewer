import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import { draftArgs, makeContextLines, useStoryDraft } from '../../../../.storybook/draft';
import {
  commits,
  commitSpecificThread,
  diff,
  lineThread,
  PR_ID,
  suggestionThread,
} from '../../../../.storybook/fixtures';
import { withThreadActions } from '../../../../.storybook/thread-actions';
import DiffLines from './DiffLines';
import { contextCacheKey, findAnchorMatchInDiff, parseFileDiff } from '@/app/prs/[id]/utils';
import { LineType } from '@/lib/enum';

const FILE = 'lib/total.ts';
const diffLines = parseFileDiff(diff, FILE);

const commitSpecificMatch = findAnchorMatchInDiff(
  diffLines,
  commitSpecificThread.comment.anchor_content,
  commitSpecificThread.comment.anchor_context_before,
  commitSpecificThread.comment.anchor_context_after,
  commitSpecificThread.comment.line_type,
)!;

const meta = {
  component: DiffLines,
  decorators: [
    withThreadActions,
    (Story) => (
      <div className="file-diff">
        <Story />
      </div>
    ),
  ],
  args: {
    filePath: FILE,
    diffLines,
    canExpand: true,
    fileComments: [],
    matchedCommitComments: [],
    commits,
    displayedCommitSha: null,
    contextLines: makeContextLines(),
    draft: draftArgs,
    addComment: fn(),
    prId: PR_ID,
    onJumpToComment: fn(),
  },
  render: function Render(args) {
    const draft = useStoryDraft(args.draft);
    return (
      <DiffLines
        {...args}
        draft={draft}
        addComment={() => {
          args.addComment();
          draft.reset();
        }}
      />
    );
  },
} satisfies Meta<typeof DiffLines>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithThreads: Story = {
  args: { fileComments: [lineThread, suggestionThread] },
};

export const WithCommitSpecificComment: Story = {
  args: {
    matchedCommitComments: [{ item: commitSpecificThread, match: commitSpecificMatch }],
  },
};

export const Commenting: Story = {
  args: {
    draft: {
      ...draftArgs,
      commentingAt: { file: FILE, startLine: 23, endLine: 25, lineType: LineType.New },
      newComment: 'This could be a guard clause.',
    },
  },
};

export const ExpandedContext: Story = {
  args: {
    contextLines: makeContextLines({
      expandedContext: new Map([
        [
          contextCacheKey(null, FILE, 0, 'up'),
          [
            '',
            'export interface LineItem {',
            '  sku: string;',
            '  price: number;',
            '  qty: number;',
            '}',
            '',
            '/**',
            ' * Sums the price of every line item.',
            ' */',
          ],
        ],
        [
          contextCacheKey(null, FILE, 0, 'down'),
          [
            '',
            'export function itemCount(items: LineItem[]): number {',
            '  return items.reduce((n, item) => n + item.qty, 0);',
            '}',
          ],
        ],
      ]),
      fileLineCount: () => 34,
    }),
  },
};

export const LoadingContext: Story = {
  args: {
    contextLines: makeContextLines({
      loadingContext: new Set([contextCacheKey(null, FILE, 0, 'up')]),
    }),
  },
};

export const DeletedFile: Story = {
  args: {
    filePath: 'lib/legacy/sum.ts',
    diffLines: parseFileDiff(diff, 'lib/legacy/sum.ts'),
    canExpand: false,
  },
};

// More than MAX_LINES_DEFAULT lines, cut short with a ShowAllLinesButton.
export const LargeDiff: Story = {
  args: {
    filePath: 'lib/rates.ts',
    diffLines: [
      '@@ -0,0 +1,320 @@',
      ...Array.from({ length: 320 }, (_, i) => `+export const RATE_${i + 1} = ${(i + 1) / 100};`),
    ],
  },
};

// Each change with its ChangeReviewedToggle, the first of them reviewed.
export const ReviewingChanges: Story = {
  args: { reviewedChanges: [0], onToggleChangeReviewed: fn() },
};

// A file marked reviewed: every change shows as reviewed.
export const ReviewedFile: Story = {
  args: { allChangesReviewed: true, onToggleChangeReviewed: fn() },
};
