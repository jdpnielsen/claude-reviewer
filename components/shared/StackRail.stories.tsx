import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { GitPullRequest } from 'lucide-react';
import type { ReactNode } from 'react';

import { treeGuides } from '../../lib/stack-grouping';
import StackRail from './StackRail';

// StackRail draws absolutely positioned lines inside a .stack-row, which sets
// the --rail-* variables, so the stories render it in one, next to the icon
// the lines connect.
function Row({ depth, title, children }: { depth: number; title: string; children: ReactNode }) {
  return (
    <li className="stack-row" style={{ paddingLeft: `calc(1rem + ${depth} * var(--rail-step))` }}>
      {children}
      <GitPullRequest size={16} className="stack-row-icon" />
      <div className="stack-row-body">
        <div className="stack-row-title">
          <span className="title">{title}</span>
        </div>
      </div>
    </li>
  );
}

const depths = [0, 1, 2, 2, 1];
const titles = [
  'Add LineItem model',
  'Add order totals with discounts',
  'Show totals in the cart',
  'Export totals to CSV',
  'Validate line items',
];

const meta = {
  component: StackRail,
  args: { depth: 1, guides: [false], hasChildren: false },
  render: (args) => (
    <ol className="stack-list">
      <Row depth={args.depth} title={`Depth ${args.depth}`}>
        <StackRail {...args} />
      </Row>
    </ol>
  ),
} satisfies Meta<typeof StackRail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const LastChild: Story = {};

export const ChildWithSibling: Story = {
  args: { guides: [true] },
};

export const RootWithChildren: Story = {
  args: { depth: 0, guides: [], hasChildren: true },
};

export const Tree: Story = {
  render: () => {
    const guides = treeGuides(depths);
    return (
      <ol className="stack-list">
        {depths.map((depth, i) => (
          <Row key={i} depth={depth} title={titles[i]}>
            <StackRail depth={depth} {...guides[i]} />
          </Row>
        ))}
      </ol>
    );
  },
};
