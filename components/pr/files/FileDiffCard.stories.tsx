import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import { draftArgs, makeContextLines, useStoryDraft } from '../../../.storybook/draft';
import {
  commits,
  commitSpecificThread,
  diff,
  files,
  lineThread,
  makeComment,
  pr,
  PR_ID,
  suggestionThread,
} from '../../../.storybook/fixtures';
import { withThreadActions } from '../../../.storybook/thread-actions';
import FileDiffCard from './FileDiffCard';
import { contextCacheKey } from '@/app/prs/[id]/utils';
import { LineType } from '@/lib/enum';

// A commit-specific comment whose anchor_content is not in the cumulative
// diff, so it is listed above the diff.
const unmatchedThread = {
  comment: makeComment({
    id: 6,
    uuid: 'cs7b8c9d',
    commit_sha: commits[0].sha,
    line_number: 22,
    end_line_number: 22,
    content: 'Name this `subtotal`?',
    anchor_content: '  let total = 0;',
  }),
  replies: [],
};

const meta = {
  component: FileDiffCard,
  decorators: [withThreadActions],
  args: {
    file: files[0],
    diff,
    fileComments: [],
    commitSpecificComments: [],
    commits,
    displayedCommitSha: null,
    contextLines: makeContextLines(),
    repoPath: pr.repo_path,
    isReviewed: false,
    toggleReviewed: fn(),
    prId: PR_ID,
    onJumpToComment: fn(),
    isExpanded: true,
    toggleFile: fn(),
    isPreview: false,
    togglePreview: fn(),
    draft: draftArgs,
    addComment: fn(),
  },
  render: function Render(args) {
    const draft = useStoryDraft(args.draft);
    const [isExpanded, setIsExpanded] = useState(args.isExpanded);
    const [isPreview, setIsPreview] = useState(args.isPreview);
    const [isReviewed, setIsReviewed] = useState(args.isReviewed);
    return (
      <FileDiffCard
        {...args}
        draft={draft}
        addComment={() => {
          args.addComment();
          draft.reset();
        }}
        isExpanded={isExpanded}
        toggleFile={(path) => {
          args.toggleFile(path);
          setIsExpanded((e) => !e);
        }}
        isPreview={isPreview}
        togglePreview={(path) => {
          args.togglePreview(path);
          setIsPreview((p) => !p);
        }}
        isReviewed={isReviewed}
        toggleReviewed={() => {
          args.toggleReviewed();
          setIsReviewed((r) => !r);
        }}
      />
    );
  },
} satisfies Meta<typeof FileDiffCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Collapsed: Story = {
  args: { isExpanded: false },
};

export const Reviewed: Story = {
  args: { isReviewed: true, isExpanded: false },
};

export const ReviewedViaCommits: Story = {
  args: { isReviewed: true, reviewedVia: 'commits', isExpanded: false },
};

export const WithThreads: Story = {
  args: { fileComments: [lineThread, suggestionThread] },
};

export const WithCommitSpecificComments: Story = {
  args: { commitSpecificComments: [commitSpecificThread, unmatchedThread] },
};

export const Commenting: Story = {
  args: {
    draft: {
      ...draftArgs,
      commentingAt: { file: files[0].path, startLine: 28, endLine: 28, lineType: LineType.New },
    },
  },
};

export const ExpandedContext: Story = {
  args: {
    contextLines: makeContextLines({
      expandedContext: new Map([
        [
          contextCacheKey(null, files[0].path, 0, 'up'),
          ['', 'export interface LineItem {', '  price: number;', '  qty: number;', '}', ''],
        ],
      ]),
    }),
  },
};

export const AddedFile: Story = {
  args: { file: files[1] },
};

export const DeletedFile: Story = {
  args: { file: files[2] },
};

export const Markdown: Story = {
  args: { file: files[3] },
};

export const MarkdownPreview: Story = {
  args: { file: files[3], isPreview: true },
};

export const RepoGone: Story = {
  args: { repoPath: null },
};
