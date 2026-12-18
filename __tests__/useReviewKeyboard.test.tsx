import { beforeEach, describe, expect, test, vi } from 'vitest';

import { act, fireEvent, render, screen } from '../test-config/render';
import { useReviewKeyboard } from '@/app/prs/[id]/hooks/useReviewKeyboard';

// jsdom does no layout, so the cards' boxes come from this: the tab bar ends
// at 100px, each card is 500px tall, and `scrollY` moves them up.
const TABBAR_BOTTOM = 100;
const CARD_HEIGHT = 500;
const FILES = ['a.ts', 'b.ts', 'c.ts'];
let scrollY = 0;

const cardTop = (path: string) => TABBAR_BOTTOM + 20 + FILES.indexOf(path) * CARD_HEIGHT - scrollY;
// Scrolls a card's top to 20px below the tab bar, as scrollIntoMain does.
const scrollToCard = (path: string) => {
  scrollY = FILES.indexOf(path) * CARD_HEIGHT;
};

beforeEach(() => {
  scrollY = 0;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const top = this.classList.contains('pr-tabbar') ? 0 : cardTop(this.id);
    const bottom = this.classList.contains('pr-tabbar') ? TABBAR_BOTTOM : top + CARD_HEIGHT;
    return { top, bottom } as DOMRect;
  });
});

function Harness(props: {
  enabled?: boolean;
  toggleFile?: (path: string) => void;
  toggleFileReviewed?: (path: string) => void;
  nextCommit?: () => void;
}) {
  const keyboard = useReviewKeyboard({
    enabled: props.enabled ?? true,
    files: FILES,
    cardId: (path) => path,
    scrollToCard,
    toggleFile: props.toggleFile ?? (() => {}),
    isFileReviewed: () => false,
    toggleFileReviewed: props.toggleFileReviewed ?? (() => {}),
    previousCommit: null,
    nextCommit: props.nextCommit ?? null,
    toggleCommitReviewed: null,
    toggleMessageReviewed: null,
  });
  return (
    <>
      <div className="pr-tabbar" />
      {FILES.map((path) => (
        <div key={path} id={path} />
      ))}
      <output>{keyboard.currentFile ?? 'none'}</output>
    </>
  );
}

const press = (key: string) =>
  act(() => {
    fireEvent.keyDown(document.documentElement, { key });
  });

describe('useReviewKeyboard', () => {
  test('"j" and "k" step through the files', () => {
    render(<Harness />);
    press('j');
    expect(screen.getByRole('status')).toHaveTextContent('b.ts');
    press('j');
    press('j');
    expect(screen.getByRole('status')).toHaveTextContent('c.ts');
    press('k');
    expect(screen.getByRole('status')).toHaveTextContent('b.ts');
  });

  test('"k" part-way down a file goes back to its top', () => {
    render(<Harness />);
    scrollY = CARD_HEIGHT + 200;
    press('k');
    expect(screen.getByRole('status')).toHaveTextContent('b.ts');
    expect(scrollY).toBe(CARD_HEIGHT);
  });

  test('"o" and "v" apply to the current file, and "v" moves on to the next', () => {
    const toggleFile = vi.fn<(path: string) => void>();
    const toggleFileReviewed = vi.fn<(path: string) => void>();
    render(<Harness toggleFile={toggleFile} toggleFileReviewed={toggleFileReviewed} />);
    press('o');
    expect(toggleFile).toHaveBeenCalledWith('a.ts');
    press('v');
    expect(toggleFileReviewed).toHaveBeenCalledWith('a.ts');
    expect(screen.getByRole('status')).toHaveTextContent('b.ts');
  });

  test('"i" runs nextCommit', () => {
    const nextCommit = vi.fn<() => void>();
    render(<Harness nextCommit={nextCommit} />);
    press('i');
    expect(nextCommit).toHaveBeenCalledOnce();
  });

  test('the keys do nothing when disabled or while a dialog is open', () => {
    const nextCommit = vi.fn<() => void>();
    const { rerender } = render(<Harness enabled={false} nextCommit={nextCommit} />);
    press('j');
    press('i');
    expect(screen.getByRole('status')).toHaveTextContent('none');
    rerender(
      <>
        <div role="dialog" aria-modal="true" />
        <Harness nextCommit={nextCommit} />
      </>,
    );
    press('i');
    expect(nextCommit).not.toHaveBeenCalled();
  });
});
