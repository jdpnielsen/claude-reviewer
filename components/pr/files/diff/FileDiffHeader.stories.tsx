import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';

import { files } from '../../../../.storybook/fixtures';
import FileDiffHeader from './FileDiffHeader';
import { ChangeType } from '@/lib/enum';

const meta = {
  component: FileDiffHeader,
  decorators: [
    (Story) => (
      <div className="file-diff">
        <Story />
      </div>
    ),
  ],
  args: {
    file: files[0],
    modeChange: null,
    isExpanded: true,
    onToggle: fn(),
    preview: null,
    editorUrl: 'vscode://file//Users/dev/projects/shop/lib/total.ts:20',
    isReviewed: false,
    onToggleReviewed: fn(),
  },
  render: function Render(args) {
    const [isExpanded, setIsExpanded] = useState(args.isExpanded);
    const [isReviewed, setIsReviewed] = useState(args.isReviewed);
    return (
      <FileDiffHeader
        {...args}
        isExpanded={isExpanded}
        onToggle={() => {
          args.onToggle();
          setIsExpanded((e) => !e);
        }}
        isReviewed={isReviewed}
        onToggleReviewed={() => {
          args.onToggleReviewed();
          setIsReviewed((r) => !r);
        }}
      />
    );
  },
} satisfies Meta<typeof FileDiffHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Expanded: Story = {};

export const Collapsed: Story = {
  args: { isExpanded: false },
};

export const Reviewed: Story = {
  args: { isReviewed: true },
};

export const ReviewedViaPreview: Story = {
  args: { isReviewed: true, reviewedVia: 'preview' },
};

export const ModeChange: Story = {
  args: { modeChange: { from: '100644', to: '100755' } },
};

export const MarkdownWithPreview: Story = {
  args: {
    file: files[3],
    preview: { active: false, onToggle: fn() },
    editorUrl: 'vscode://file//Users/dev/projects/shop/README.md:1',
  },
};

export const Generated: Story = {
  args: {
    file: {
      path: 'dist/index.js',
      changeType: ChangeType.Modified,
      additions: 412,
      deletions: 398,
      generated: true,
    },
    isExpanded: false,
  },
};

export const DeletedFile: Story = {
  args: { file: files[2], editorUrl: null },
};

export const LongPath: Story = {
  args: {
    file: {
      ...files[0],
      path: 'apps/frontend/app/screens/BillingScreen/screens/SubscriptionScreen/components/SignupConfirmationModal/__tests__/SignupConfirmationModal.unit.test.tsx',
    },
  },
};

export const Renamed: Story = {
  args: {
    file: {
      ...files[0],
      path: 'backend/graphql/resolvers/cancellationReason.ts',
      oldPath: 'backend/graphql/cancellationReason.ts',
      changeType: ChangeType.Renamed,
    },
  },
};
