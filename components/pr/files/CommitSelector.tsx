'use client';

import { ActionIcon, Badge, Button, Group, Menu, Text } from '@mantine/core';
import {
  ArrowLeftToLine,
  ArrowRightToLine,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GitCommit,
  Layers,
} from 'lucide-react';
import Link from 'next/link';

import classes from './CommitSelector.module.css';
import type { CommitInfo } from '@/app/prs/[id]/types';
import type { AbsorbedCommit } from '@/lib/git';

// Green tint for a commit's icon once every file it touches has a current
// reviewed mark (see reviewedCommits on PRData / the GET /api/prs/[id]
// route) - the same color the file-level "Reviewed" badge uses.
const REVIEWED_COLOR = '#3fb950';
// Amber once the review has started on it - a file or the message marked,
// or a comment made - but it isn't reviewed in full.
const PARTIALLY_REVIEWED_COLOR = '#d29922';

interface CommitSelectorProps {
  // `absorbed` is set on the autosquash preview's commits - the ones folded
  // into each, counted on its row.
  commits: (CommitInfo & { absorbed?: AbsorbedCommit[] })[];
  selectedCommit: string | null;
  selectCommit: (sha: string | null) => void;
  reviewedCommits: string[];
  partiallyReviewedCommits: string[];
  // The PRs before and after this one in its stack. The previous and next
  // buttons link to them on the first and last commit, and in the "All
  // commits" view.
  previousPR?: StackLink | null;
  nextPR?: StackLink | null;
}

export interface StackLink {
  title: string;
  href: string;
}

export default function CommitSelector({
  commits,
  selectedCommit,
  selectCommit,
  reviewedCommits,
  partiallyReviewedCommits,
  previousPR = null,
  nextPR = null,
}: CommitSelectorProps) {
  if (commits.length === 0) return null;

  // `commits` is oldest-first (see lib/git.ts listCommits) so index order
  // matches authorship order - prev/next just walk the array.
  // A one-commit PR has no real "All commits" view distinct from that
  // commit's own diff (see page.tsx's soleCommit) - so it's treated as
  // selected here too, even before the user has ever picked it explicitly.
  const selectedIndex = selectedCommit
    ? commits.findIndex((c) => c.sha === selectedCommit)
    : commits.length === 1
      ? 0
      : -1;
  const current = selectedIndex >= 0 ? commits[selectedIndex] : null;
  const canGoPrev = selectedIndex > 0;
  const canGoNext = selectedIndex >= 0 && selectedIndex < commits.length - 1;

  const reviewColor = (sha: string) =>
    reviewedCommits.includes(sha)
      ? REVIEWED_COLOR
      : partiallyReviewedCommits.includes(sha)
        ? PARTIALLY_REVIEWED_COLOR
        : undefined;
  const reviewTitle = (sha: string) =>
    reviewedCommits.includes(sha)
      ? ' - reviewed'
      : partiallyReviewedCommits.includes(sha)
        ? ' - partially reviewed'
        : '';

  const goPrev = () => canGoPrev && selectCommit(commits[selectedIndex - 1].sha);
  const goNext = () => canGoNext && selectCommit(commits[selectedIndex + 1].sha);

  // The buttons stay in place in the "All commits" view, as links to the
  // adjacent PRs or disabled, and the trigger has a fixed width (see CommitSelector.module.css), so nothing
  // in the tab bar moves while stepping through commits and PRs.
  return (
    <Group gap={4} wrap="nowrap" miw={0}>
      {!canGoPrev && previousPR ? (
        <StackLinkButton link={previousPR} direction="previous" />
      ) : (
        <ActionIcon
          variant="default"
          size="input-xs"
          onClick={goPrev}
          disabled={!canGoPrev}
          title="Previous commit"
          aria-label="Previous commit"
        >
          <ChevronLeft size={14} />
        </ActionIcon>
      )}

      <Menu
        position="bottom-start"
        width={360}
        classNames={{ item: classes.item, itemLabel: classes.itemLabel }}
      >
        <Menu.Target>
          <Button
            size="xs"
            variant="default"
            classNames={{ root: classes.trigger, inner: classes.inner, label: classes.label }}
            leftSection={
              current ? (
                <GitCommit size={14} color={reviewColor(current.sha)} />
              ) : (
                <Layers size={14} />
              )
            }
            rightSection={<ChevronDown size={14} />}
          >
            {current ? (
              <Group gap="xs" wrap="nowrap" miw={0} w="100%" justify="space-between">
                <Text span inherit truncate>
                  {current.message}
                </Text>
                <Text span ff="monospace" fz="xs" c="dimmed" className={classes.sha}>
                  {current.shortSha}
                </Text>
              </Group>
            ) : (
              <Text span inherit truncate>
                All commits ({commits.length})
              </Text>
            )}
          </Button>
        </Menu.Target>

        <Menu.Dropdown mah={320} style={{ overflowY: 'auto' }}>
          {commits.length > 1 && (
            <Menu.Item
              leftSection={<Layers size={14} />}
              aria-current={selectedCommit === null}
              onClick={() => selectCommit(null)}
            >
              All commits ({commits.length})
            </Menu.Item>
          )}
          {commits.map((commit) => (
            <Menu.Item
              key={commit.sha}
              leftSection={<GitCommit size={14} color={reviewColor(commit.sha)} />}
              rightSection={
                <Group gap="xs" wrap="nowrap">
                  {commit.absorbed && commit.absorbed.length > 0 && (
                    <Badge
                      size="xs"
                      variant="light"
                      radius="xl"
                      title={`Folds in:\n${commit.absorbed.map((a) => a.message).join('\n')}`}
                    >
                      +{commit.absorbed.length}
                    </Badge>
                  )}
                  <Text span ff="monospace" fz="xs" c="dimmed">
                    {commit.shortSha}
                  </Text>
                </Group>
              }
              aria-current={current?.sha === commit.sha}
              onClick={() => selectCommit(commit.sha)}
              title={`${commit.shortSha} by ${commit.author}${reviewTitle(commit.sha)}`}
            >
              <Text span inherit truncate display="block">
                {commit.message}
              </Text>
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>

      {!canGoNext && nextPR ? (
        <StackLinkButton link={nextPR} direction="next" />
      ) : (
        <ActionIcon
          variant="default"
          size="input-xs"
          onClick={goNext}
          disabled={!canGoNext}
          title="Next commit"
          aria-label="Next commit"
        >
          <ChevronRight size={14} />
        </ActionIcon>
      )}
    </Group>
  );
}

// Takes the place of the previous or next commit button at either end of the
// commit list and in the "All commits" view, with an icon that ends in a bar so it doesn't look like another
// step within this PR.
function StackLinkButton({ link, direction }: { link: StackLink; direction: 'previous' | 'next' }) {
  const label = `${direction === 'previous' ? 'Previous' : 'Next'} PR: ${link.title}`;
  return (
    <ActionIcon
      component={Link}
      href={link.href}
      variant="default"
      size="input-xs"
      title={label}
      aria-label={label}
    >
      {direction === 'previous' ? <ArrowLeftToLine size={14} /> : <ArrowRightToLine size={14} />}
    </ActionIcon>
  );
}
