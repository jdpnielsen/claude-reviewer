import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  CheckCheck,
  Check,
  FileDiff,
  FileText,
  GitCommit,
  Layers,
  MessageSquare,
  MessageSquareText,
  RefreshCw,
  Combine,
  Space,
} from 'lucide-react';

import type { ReviewKeyboard } from '@/app/prs/[id]/hooks/useReviewKeyboard';
import type { CommitInfo, PRData } from '@/app/prs/[id]/types';
import type { PRViewTab } from '@/components/pr/header/PRTabs';
import { buildQuery } from '@/lib/api-client';
import type { Command, CommandGroup } from '@/lib/commands';
import { HOTKEYS } from '@/lib/keyboard';

interface StackLink {
  title: string;
  href: string;
}

interface PRCommandsOptions {
  id: string;
  data: PRData;
  activeTab: PRViewTab;
  // The ?view= query parameter, which the links keep.
  view: string | null;
  displayCommits: CommitInfo[];
  selectedCommit: string | null;
  displayedCommitSha: string | null;
  isCommitReviewed: boolean;
  isMessageReviewed: boolean;
  previousCommit: (() => void) | null;
  nextCommit: (() => void) | null;
  previousPR: StackLink | null | undefined;
  nextPR: StackLink | null | undefined;
  autosquash: { on: boolean; toggle: () => void } | null;
  hideWhitespace: { on: boolean; toggle: () => void } | null;
  keyboard: ReviewKeyboard;
  navigate: (href: string) => void;
  selectCommit: (sha: string | null) => void;
  toggleCommitReviewed: () => void;
  toggleMessageReviewed: () => void;
  expandAll: () => void;
  collapseAll: () => void;
  sync: () => void;
}

const compact = (commands: (Command | false | null | undefined)[]): Command[] =>
  commands.filter((c): c is Command => !!c);

// The PR page's commands for the command palette (see useRegisterCommands):
// the Files tab's review actions, the PR's tabs and actions, and its commits
// and files to go to.
export function prCommands(o: PRCommandsOptions): CommandGroup[] {
  const { id, data, keyboard } = o;
  const onFiles = o.activeTab === 'files';
  // The ?commit= and ?view= query the tab links keep.
  const commitQuery = buildQuery({ commit: o.selectedCommit, view: o.view });
  const commitHref = (sha: string | null) =>
    `/prs/${id}${buildQuery({ commit: sha, view: o.view })}`;
  const groups: CommandGroup[] = [];

  if (onFiles) {
    groups.push({
      group: 'Review',
      commands: compact([
        {
          id: 'next-file',
          label: 'Next file',
          icon: ChevronDown,
          hotkey: HOTKEYS.nextFile,
          run: keyboard.nextFile,
        },
        {
          id: 'previous-file',
          label: 'Previous file',
          icon: ChevronUp,
          hotkey: HOTKEYS.previousFile,
          run: keyboard.previousFile,
        },
        {
          id: 'toggle-file',
          label: 'Expand or collapse the file',
          icon: ChevronsUpDown,
          hotkey: HOTKEYS.toggleFile,
          run: keyboard.toggleCurrentFile,
        },
        {
          id: 'file-reviewed',
          label: 'Mark the file reviewed',
          icon: Check,
          hotkey: HOTKEYS.fileReviewed,
          run: keyboard.toggleCurrentFileReviewed,
        },
        o.nextCommit && {
          id: 'next-commit',
          label: 'Next commit',
          icon: ChevronRight,
          hotkey: HOTKEYS.nextCommit,
          run: o.nextCommit,
        },
        o.previousCommit && {
          id: 'previous-commit',
          label: 'Previous commit',
          icon: ChevronLeft,
          hotkey: HOTKEYS.previousCommit,
          run: o.previousCommit,
        },
        o.displayedCommitSha !== null && {
          id: 'commit-reviewed',
          label: o.isCommitReviewed ? 'Unmark the commit reviewed' : 'Mark the commit reviewed',
          icon: CheckCheck,
          hotkey: HOTKEYS.commitReviewed,
          run: o.toggleCommitReviewed,
        },
        o.displayedCommitSha !== null && {
          id: 'message-reviewed',
          label: o.isMessageReviewed
            ? 'Unmark the commit message reviewed'
            : 'Mark the commit message reviewed',
          icon: MessageSquareText,
          hotkey: HOTKEYS.messageReviewed,
          run: o.toggleMessageReviewed,
        },
        { id: 'expand-all', label: 'Expand all files', icon: ChevronsUpDown, run: o.expandAll },
        {
          id: 'collapse-all',
          label: 'Collapse all files',
          icon: ChevronsDownUp,
          run: o.collapseAll,
        },
        o.autosquash && {
          id: 'autosquash',
          label: o.autosquash.on
            ? 'Turn off the autosquash preview'
            : 'Turn on the autosquash preview',
          icon: Combine,
          run: o.autosquash.toggle,
        },
        o.hideWhitespace && {
          id: 'hide-whitespace',
          label: o.hideWhitespace.on ? 'Show whitespace changes' : 'Hide whitespace changes',
          icon: Space,
          run: o.hideWhitespace.toggle,
        },
      ]),
    });
  }

  groups.push({
    group: 'Pull request',
    commands: compact([
      !onFiles && {
        id: 'tab-files',
        label: 'Files changed',
        icon: FileDiff,
        run: () => o.navigate(`/prs/${id}${commitQuery}`),
      },
      o.activeTab !== 'conversation' && {
        id: 'tab-conversation',
        label: 'Conversation',
        icon: MessageSquare,
        run: () => o.navigate(`/prs/${id}/conversation${commitQuery}`),
      },
      data.stack &&
        o.activeTab !== 'stack' && {
          id: 'tab-stack',
          label: 'Stack',
          icon: Layers,
          run: () => o.navigate(`/prs/${id}/stack${commitQuery}`),
        },
      o.previousPR && {
        id: 'previous-pr',
        label: 'Previous PR in the stack',
        description: o.previousPR.title,
        icon: ArrowLeft,
        hotkey: HOTKEYS.previousPR,
        run: () => o.navigate(o.previousPR!.href),
      },
      o.nextPR && {
        id: 'next-pr',
        label: 'Next PR in the stack',
        description: o.nextPR.title,
        icon: ArrowRight,
        hotkey: HOTKEYS.nextPR,
        run: () => o.navigate(o.nextPR!.href),
      },
      data.repoAvailable && {
        id: 'sync',
        label: 'Sync with the branch',
        icon: RefreshCw,
        run: o.sync,
      },
    ]),
  });

  if (o.displayCommits.length > 1) {
    groups.push({
      group: 'Commits',
      commands: compact([
        o.selectedCommit !== null && {
          id: 'all-commits',
          label: 'All commits',
          icon: Layers,
          run: () => (onFiles ? o.selectCommit(null) : o.navigate(commitHref(null))),
        },
        ...o.displayCommits.map((commit) => ({
          id: `commit-${commit.sha}`,
          label: commit.message.split('\n')[0],
          description: commit.shortSha,
          keywords: [commit.sha],
          icon: GitCommit,
          run: () => (onFiles ? o.selectCommit(commit.sha) : o.navigate(commitHref(commit.sha))),
        })),
      ]),
    });
  }

  if (onFiles) {
    groups.push({
      group: 'Files',
      commands: data.files.map((file) => ({
        id: `file-${file.path}`,
        label: file.path,
        icon: FileText,
        run: () => keyboard.goToFile(file.path),
      })),
    });
  }

  return groups;
}
