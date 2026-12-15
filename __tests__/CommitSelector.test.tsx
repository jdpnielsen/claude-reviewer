/**
 * Tests for the commit selector's previous and next buttons: they step
 * through the PR's commits, and at either end of a stacked PR they link to
 * the previous or next PR in the stack instead.
 */
import { render, screen } from '../test-config/render';
import type { CommitInfo } from '@/app/prs/[id]/types';
import CommitSelector, { type StackLink } from '@/components/pr/files/CommitSelector';

const commit = (sha: string): CommitInfo => ({
  sha,
  shortSha: sha.slice(0, 7),
  message: `Commit ${sha}`,
  body: '',
  author: 'Test User',
  date: '2026-01-01T00:00:00Z',
});

const commits = [commit('aaaaaaa1'), commit('bbbbbbb2'), commit('ccccccc3')];
const previousPR = { title: 'Add the model', href: '/prs/prev?commit=p1' };
const nextPR = { title: 'Document it', href: '/prs/next?commit=n1' };

const renderAt = (
  selectedCommit: string,
  links: { previousPR: StackLink | null; nextPR: StackLink | null } = { previousPR, nextPR },
) =>
  render(
    <CommitSelector
      commits={commits}
      selectedCommit={selectedCommit}
      selectCommit={() => {}}
      reviewedCommits={[]}
      partiallyReviewedCommits={[]}
      {...links}
    />,
  );

describe('CommitSelector', () => {
  test('a middle commit steps to the commits on either side', () => {
    renderAt('bbbbbbb2');
    expect(screen.getByRole('button', { name: 'Previous commit' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Next commit' })).toBeEnabled();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  test('the first commit links to the previous PR in the stack', () => {
    renderAt('aaaaaaa1');
    expect(screen.getByRole('link', { name: 'Previous PR: Add the model' })).toHaveAttribute(
      'href',
      previousPR.href,
    );
    expect(screen.getByRole('button', { name: 'Next commit' })).toBeEnabled();
  });

  test('the last commit links to the next PR in the stack', () => {
    renderAt('ccccccc3');
    expect(screen.getByRole('link', { name: 'Next PR: Document it' })).toHaveAttribute(
      'href',
      nextPR.href,
    );
    expect(screen.getByRole('button', { name: 'Previous commit' })).toBeEnabled();
  });

  test('without an adjacent PR the button at that end is disabled', () => {
    renderAt('ccccccc3', { previousPR, nextPR: null });
    expect(screen.getByRole('button', { name: 'Next commit' })).toBeDisabled();
  });
});
