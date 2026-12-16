'use client';

import { useHotkeys } from '@mantine/hooks';
import { useState } from 'react';

import { HOTKEYS } from '@/lib/keyboard';

// How far below the tab bar the page scrolls a card's top - see
// scrollIntoMain in page.tsx.
const CARD_OFFSET_PX = 20;

interface ReviewKeyboardOptions {
  // False off the Files tab, where the keys do nothing.
  enabled: boolean;
  // The files' paths, in the order the cards are shown.
  files: string[];
  cardId: (path: string) => string;
  scrollToCard: (path: string) => void;
  toggleFile: (path: string) => void;
  isFileReviewed: (path: string) => boolean;
  toggleFileReviewed: (path: string) => void;
  // Null when there is nothing to step to, or no commit is displayed.
  previousCommit: (() => void) | null;
  nextCommit: (() => void) | null;
  toggleCommitReviewed: (() => void) | null;
  toggleMessageReviewed: (() => void) | null;
}

export interface ReviewKeyboard {
  // The file the keys apply to, outlined on its card; null until a key or a
  // click in the file tree picks one.
  currentFile: string | null;
  goToFile: (path: string) => void;
  nextFile: () => void;
  previousFile: () => void;
  toggleCurrentFile: () => void;
  toggleCurrentFileReviewed: () => void;
}

const tabbarBottom = () =>
  document.querySelector('.pr-tabbar')?.getBoundingClientRect().bottom ?? 0;

// The Files tab's keyboard shortcuts (see HOTKEYS), and the file they apply
// to. That file is the one last picked, while its card is on screen, or else
// the card at the top of the visible area, so the keys follow scrolling with
// the mouse too.
export function useReviewKeyboard(options: ReviewKeyboardOptions): ReviewKeyboard {
  const { enabled, files, cardId } = options;
  const [currentFile, setCurrentFile] = useState<string | null>(null);

  const rect = (path: string) => document.getElementById(cardId(path))?.getBoundingClientRect();

  // The current file's index, and whether it was picked rather than read
  // from the scroll position; -1 when there are no files.
  const resolveCurrent = (): { index: number; picked: boolean } => {
    const top = tabbarBottom();
    if (currentFile !== null) {
      const index = files.indexOf(currentFile);
      const r = rect(currentFile);
      if (index >= 0 && r && r.bottom > top && r.top < window.innerHeight) {
        return { index, picked: true };
      }
    }
    const index = files.findIndex((path) => (rect(path)?.bottom ?? 0) > top + 1);
    return { index: index === -1 ? files.length - 1 : index, picked: false };
  };

  const goToFile = (path: string) => {
    setCurrentFile(path);
    options.scrollToCard(path);
  };

  const nextFile = () => {
    if (files.length === 0) return;
    const { index, picked } = resolveCurrent();
    // A card the scroll position reached but whose top is still below the
    // line cards scroll to is the next one, not the one after it.
    const r = rect(files[index]);
    const notReached = !picked && r && r.top > tabbarBottom() + CARD_OFFSET_PX + 2;
    goToFile(files[notReached ? index : Math.min(index + 1, files.length - 1)]);
  };

  const previousFile = () => {
    if (files.length === 0) return;
    const { index } = resolveCurrent();
    // Part-way down a card, go back to its top first.
    const r = rect(files[index]);
    const partWay = r && r.top < tabbarBottom() + CARD_OFFSET_PX - 2;
    goToFile(files[partWay ? index : Math.max(index - 1, 0)]);
  };

  const withCurrent = (run: (path: string) => void) => () => {
    const { index } = resolveCurrent();
    if (index < 0) return;
    setCurrentFile(files[index]);
    run(files[index]);
  };

  const toggleCurrentFile = withCurrent(options.toggleFile);
  // Marking a file reviewed collapses it and scrolls to the next card (see
  // toggleFileReviewed in page.tsx), so the next file becomes current.
  const toggleCurrentFileReviewed = () => {
    const { index } = resolveCurrent();
    if (index < 0) return;
    const path = files[index];
    const marking = !options.isFileReviewed(path);
    options.toggleFileReviewed(path);
    setCurrentFile(marking ? (files[index + 1] ?? path) : path);
  };

  // Not while a dialog, such as the command palette, is open over the page.
  const when = (run: (() => void) | null) => () => {
    if (enabled && run && !document.querySelector('[aria-modal="true"]')) run();
  };
  useHotkeys([
    [HOTKEYS.nextFile, when(nextFile)],
    [HOTKEYS.previousFile, when(previousFile)],
    [HOTKEYS.toggleFile, when(toggleCurrentFile)],
    [HOTKEYS.fileReviewed, when(toggleCurrentFileReviewed)],
    [HOTKEYS.previousCommit, when(options.previousCommit)],
    [HOTKEYS.nextCommit, when(options.nextCommit)],
    [HOTKEYS.commitReviewed, when(options.toggleCommitReviewed)],
    [HOTKEYS.messageReviewed, when(options.toggleMessageReviewed)],
  ]);

  return {
    currentFile,
    goToFile,
    nextFile,
    previousFile,
    toggleCurrentFile,
    toggleCurrentFileReviewed,
  };
}
