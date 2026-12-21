import { ActionIcon, Tooltip } from '@mantine/core';
import { CheckCheck, Combine, Pilcrow } from 'lucide-react';

import CommitSelector, { type StackLink } from './CommitSelector';
import FileViewControls from './FileViewControls';
import type { CommitInfo } from '@/app/prs/[id]/types';
import ToggleButton from '@/components/shared/ui/ToggleButton';

type FilesToolbarProps = {
  // What the commit selector steps through.
  commits: CommitInfo[];
  selectedCommit: string | null;
  selectCommit: (sha: string | null) => void;
  reviewedCommits: string[];
  partiallyReviewedCommits: string[];
  // Where the commit selector's buttons go past either end of the commits.
  previousPR?: StackLink | null;
  nextPR?: StackLink | null;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  canExpand: boolean;
  // The "Hide whitespace" switch, while the PR's repo is there to diff.
  hideWhitespace: { on: boolean; onToggle: () => void } | null;
  // The autosquash preview switch, when it applies to this PR.
  autosquash: { on: boolean; title: string; onToggle: () => void } | null;
  // The "mark commit reviewed" switch, while one commit is displayed.
  commitReviewed: { reviewed: boolean; onToggle: () => void } | null;
};

// The Files tab's controls in the tab bar.
export default function FilesToolbar({
  commits,
  selectedCommit,
  selectCommit,
  reviewedCommits,
  partiallyReviewedCommits,
  previousPR,
  nextPR,
  onExpandAll,
  onCollapseAll,
  canExpand,
  hideWhitespace,
  autosquash,
  commitReviewed,
}: FilesToolbarProps) {
  return (
    <>
      <CommitSelector
        commits={commits}
        selectedCommit={selectedCommit}
        selectCommit={selectCommit}
        reviewedCommits={reviewedCommits}
        partiallyReviewedCommits={partiallyReviewedCommits}
        previousPR={previousPR}
        nextPR={nextPR}
      />
      <FileViewControls
        onExpandAll={onExpandAll}
        onCollapseAll={onCollapseAll}
        canExpand={canExpand}
      />
      {hideWhitespace && (
        // Icon only, with its label in a tooltip. Green while on, as
        // ToggleButton is.
        <Tooltip
          label={hideWhitespace.on ? 'Show whitespace changes' : 'Hide whitespace changes'}
          withinPortal
        >
          <ActionIcon
            size="input-xs"
            variant={hideWhitespace.on ? 'light' : 'default'}
            color={hideWhitespace.on ? 'green' : undefined}
            aria-pressed={hideWhitespace.on}
            aria-label="Hide whitespace changes"
            onClick={hideWhitespace.onToggle}
          >
            <Pilcrow size={14} />
          </ActionIcon>
        </Tooltip>
      )}
      {autosquash && (
        <ToggleButton
          compact
          active={autosquash.on}
          onClick={autosquash.onToggle}
          title={autosquash.title}
          ariaLabel="Autosquash preview"
          icon={<Combine size={14} />}
        >
          Autosquash preview
        </ToggleButton>
      )}
      {commitReviewed && (
        <ToggleButton
          compact
          active={commitReviewed.reviewed}
          onClick={commitReviewed.onToggle}
          title={
            commitReviewed.reviewed
              ? 'Marked reviewed - this commit message and every file it touches'
              : "Mark this commit's message and every file it touches as reviewed"
          }
          ariaLabel={commitReviewed.reviewed ? 'Commit reviewed' : 'Mark commit reviewed'}
          icon={<CheckCheck size={14} />}
          labels={['Mark commit reviewed', 'Commit reviewed']}
        >
          {commitReviewed.reviewed ? 'Commit reviewed' : 'Mark commit reviewed'}
        </ToggleButton>
      )}
    </>
  );
}
