'use client';

import {
  Anchor,
  Box,
  Button,
  Checkbox,
  Code,
  Group,
  Loader,
  Menu,
  Text,
  Title,
} from '@mantine/core';
import {
  ArrowLeft,
  ChevronDown,
  GitMerge,
  GitPullRequest,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useLayoutEffect, useRef, useState } from 'react';

import type { PullRequest } from '@/app/prs/[id]/types';
import PRStatusBadge from '@/components/shared/PRStatusBadge';
import PushStatusBadge from '@/components/shared/PushStatusBadge';
import CopyableText from '@/components/shared/ui/CopyableText';
import { PullRequestStatus } from '@/lib/enum';
import type { PushInfo } from '@/lib/push-status';

type PRHeaderProps = {
  pr: PullRequest;
  requestingAI: boolean;
  statusChanging: boolean;
  syncing: boolean;
  deleting: boolean;
  // False when the PR's checkout is gone - Sync and AI Review both shell out
  // to git in it, so they're disabled rather than left to fail.
  repoAvailable: boolean;
  // How the PR's branch compares with its remote-tracking branch; null or
  // left out when that isn't known.
  pushStatus?: PushInfo | null;
  onRequestAIReview: () => void;
  // `merged` records that the branch landed elsewhere (e.g. on GitHub) -
  // nothing here merges it.
  // `deleteBranch` asks for the PR's local branch to be deleted after closing.
  onClose: (merged: boolean, deleteBranch: boolean) => void;
  onReopen: () => void;
  onSync: () => void;
  onDelete: () => void;
};

export default function PRHeader({
  pr,
  requestingAI,
  statusChanging,
  syncing,
  deleting,
  repoAvailable,
  pushStatus,
  onRequestAIReview,
  onClose,
  onReopen,
  onSync,
  onDelete,
}: PRHeaderProps) {
  const [deleteBranch, setDeleteBranch] = useState(true);
  const close = (merged: boolean) => onClose(merged, repoAvailable && deleteBranch);

  const repoGoneTitle = "This PR's repository path no longer exists";
  // A request in flight shows a loader in place of the button's icon.
  const icon = (busy: boolean, Icon: LucideIcon) =>
    busy ? <Loader size={12} /> : <Icon size={12} />;

  return (
    <Box mb="md" style={{ flexShrink: 0 }}>
      <Anchor
        component={Link}
        href="/"
        c="dimmed"
        underline="never"
        mb="md"
        display="inline-flex"
        style={{ alignItems: 'center', gap: 8 }}
      >
        <ArrowLeft size={16} />
        Back
      </Anchor>

      {/* The title takes the row; below 24rem beside the buttons, they wrap
          onto a row of their own instead of squeezing it. */}
      <Group gap="sm" mb="xs" align="flex-start">
        <Group gap="sm" wrap="nowrap" align="flex-start" miw={0} style={{ flex: '1 1 24rem' }}>
          <GitPullRequest
            size={24}
            color="var(--gh-success-fg)"
            style={{ flexShrink: 0, marginTop: 4 }}
          />
          <PRTitle key={pr.uuid} title={pr.title} />
        </Group>
        <Group gap="xs">
          {pr.status !== PullRequestStatus.Merged &&
            (pr.status === PullRequestStatus.Closed ? (
              <Button
                size="xs"
                variant="default"
                c="var(--gh-success-fg)"
                onClick={onReopen}
                disabled={statusChanging}
                title="Reopen this PR for review"
                leftSection={icon(statusChanging, RotateCcw)}
              >
                Reopen
              </Button>
            ) : (
              <>
                <Button
                  size="xs"
                  variant="default"
                  c="var(--gh-accent-fg)"
                  onClick={onSync}
                  disabled={syncing || !repoAvailable}
                  title={
                    repoAvailable
                      ? 'Re-pull the branch diff (new commits, amend, rebase) and reset to pending for re-review'
                      : `Can't sync - ${repoGoneTitle}`
                  }
                  leftSection={icon(syncing, RefreshCw)}
                >
                  {syncing ? 'Syncing...' : 'Sync'}
                </Button>
                <Menu position="bottom-end" width={280} disabled={statusChanging}>
                  <Menu.Target>
                    <Button
                      size="xs"
                      variant="default"
                      c="var(--gh-danger-fg)"
                      disabled={statusChanging}
                      title="Close this PR, as merged or not"
                      leftSection={icon(statusChanging, XCircle)}
                      rightSection={<ChevronDown size={12} />}
                    >
                      Close
                    </Button>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item
                      leftSection={<GitMerge size={14} color="var(--mantine-color-violet-4)" />}
                      onClick={() => close(true)}
                    >
                      <Text size="sm" fw={600}>
                        Close as merged
                      </Text>
                      <Text size="xs" c="dimmed">
                        The branch was merged elsewhere, e.g. on GitHub
                      </Text>
                    </Menu.Item>
                    <Menu.Item
                      leftSection={<XCircle size={14} color="var(--gh-danger-fg)" />}
                      onClick={() => close(false)}
                    >
                      <Text size="sm" fw={600}>
                        Close without merging
                      </Text>
                      <Text size="xs" c="dimmed">
                        The changes were abandoned
                      </Text>
                    </Menu.Item>
                    {repoAvailable && (
                      <>
                        <Menu.Divider />
                        <Checkbox
                          size="xs"
                          px="sm"
                          py={6}
                          checked={deleteBranch}
                          onChange={(e) => setDeleteBranch(e.currentTarget.checked)}
                          label={
                            <>
                              Delete branch <Code fz="xs">{pr.head_ref}</Code>
                            </>
                          }
                        />
                      </>
                    )}
                  </Menu.Dropdown>
                </Menu>
              </>
            ))}
          <Button
            size="xs"
            color="green"
            onClick={onRequestAIReview}
            disabled={requestingAI || !repoAvailable}
            title={
              repoAvailable
                ? 'Request AI Review (with full codebase context)'
                : `Can't review - ${repoGoneTitle}`
            }
            leftSection={icon(requestingAI, Sparkles)}
          >
            {requestingAI ? 'Reviewing...' : 'AI Review'}
          </Button>
          {/* Database-only, so it stays enabled in every status and whether or
              not the repo is still there - the one action that can always
              clear a PR out. */}
          <Button
            size="xs"
            variant="default"
            c="var(--gh-danger-fg)"
            onClick={onDelete}
            disabled={deleting}
            title="Permanently delete this PR and all its review data"
            leftSection={icon(deleting, Trash2)}
          >
            Delete
          </Button>
        </Group>
        <PRStatusBadge status={pr.status} />
      </Group>

      <Group gap="md" fz="sm" c="dimmed">
        <span>#{pr.uuid}</span>
        {/* Target first, as GitHub reads it: "merge into base from head". */}
        {/* The base branch's copy icon shows in the gap before the arrow,
            and the head branch's widens the Code while it shows, which moves
            nothing as the Code ends the line. */}
        <Code
          fz="sm"
          px={6}
          style={{
            display: 'inline-flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            columnGap: '1.5rem',
            maxWidth: '100%',
            overflowWrap: 'anywhere',
          }}
        >
          <CopyableText text={pr.base_ref} title="Copy branch name" iconSpace="gap">
            {pr.base_ref}
          </CopyableText>
          <span>←</span>
          <CopyableText text={pr.head_ref} title="Copy branch name" iconSpace="hover">
            {pr.head_ref}
          </CopyableText>
        </Code>
        {pushStatus && <PushStatusBadge push={pushStatus} />}
      </Group>
    </Box>
  );
}

// The title on one line, so the tab bar below the header is at the same
// height on every PR, and doesn't move when the stack links step between PRs
// with titles of different lengths. A title cut short shows in full in its
// tooltip, and on a click, for a touch screen.
function PRTitle({ title }: { title: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const [truncated, setTruncated] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const update = () => setTruncated(el.scrollWidth > el.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [expanded]);

  return (
    <Title
      ref={ref}
      order={1}
      fz={24}
      title={truncated || expanded ? title : undefined}
      onClick={truncated || expanded ? () => setExpanded((e) => !e) : undefined}
      style={{
        minWidth: 0,
        cursor: truncated || expanded ? 'pointer' : undefined,
        ...(expanded
          ? { overflowWrap: 'anywhere' }
          : { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }),
      }}
    >
      {title}
    </Title>
  );
}
