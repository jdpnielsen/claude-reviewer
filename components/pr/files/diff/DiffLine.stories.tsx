import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';

import { diff } from '../../../../.storybook/fixtures';
import DiffLine from './DiffLine';
import { buildDiffRows } from '@/app/prs/[id]/diff-rows';
import { parseFileDiff } from '@/app/prs/[id]/utils';

const rows = buildDiffRows(parseFileDiff(diff, 'lib/total.ts'));
const contextRow = rows.find((r) => r.kind === 'ctx')!;
const addedRow = rows.find((r) => r.kind === 'add')!;
const removedRow = rows.find((r) => r.kind === 'del')!;

const meta = {
  component: DiffLine,
  decorators: [
    (Story) => (
      <div className="file-diff">
        <div className="diff-content">
          <Story />
        </div>
      </div>
    ),
  ],
  args: {
    row: addedRow,
    language: 'typescript',
    highlight: null,
    onGutterMouseDown: fn(),
    onGutterMouseEnter: fn(),
    onGutterKeyDown: fn(),
  },
} satisfies Meta<typeof DiffLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Added: Story = {};

export const Removed: Story = {
  args: { row: removedRow },
};

export const Context: Story = {
  args: { row: contextRow },
};

export const Selecting: Story = {
  args: { highlight: 'selecting' },
};

export const InCommentRange: Story = {
  args: { highlight: 'commented' },
};
