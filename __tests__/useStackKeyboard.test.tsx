import { describe, expect, test, vi } from 'vitest';

import { fireEvent, render, screen } from '../test-config/render';
import { useStackKeyboard } from '@/app/prs/[id]/hooks/useStackKeyboard';

const previousPR = { href: '/prs/prev?commit=p1' };
const nextPR = { href: '/prs/next?commit=n1' };

function Harness(props: {
  previousPR: { href: string } | null;
  nextPR: { href: string } | null;
  navigate: (href: string) => void;
}) {
  useStackKeyboard(props.previousPR, props.nextPR, props.navigate);
  return <textarea aria-label="Comment" />;
}

const press = (key: string, target: Element = document.documentElement) =>
  fireEvent.keyDown(target, { key });

describe('useStackKeyboard', () => {
  test('"," and "." open the previous and next PR', () => {
    const navigate = vi.fn<(href: string) => void>();
    render(<Harness previousPR={previousPR} nextPR={nextPR} navigate={navigate} />);
    press(',');
    expect(navigate).toHaveBeenLastCalledWith(previousPR.href);
    press('.');
    expect(navigate).toHaveBeenLastCalledWith(nextPR.href);
  });

  test('a key does nothing at the end of the stack', () => {
    const navigate = vi.fn<(href: string) => void>();
    render(<Harness previousPR={null} nextPR={nextPR} navigate={navigate} />);
    press(',');
    expect(navigate).not.toHaveBeenCalled();
  });

  test('"." typed in a text field does not open the next PR', () => {
    const navigate = vi.fn<(href: string) => void>();
    render(<Harness previousPR={previousPR} nextPR={nextPR} navigate={navigate} />);
    press('.', screen.getByLabelText('Comment'));
    expect(navigate).not.toHaveBeenCalled();
  });

  test('a key does nothing while a dialog is open', () => {
    const navigate = vi.fn<(href: string) => void>();
    render(
      <>
        <div role="dialog" aria-modal="true" />
        <Harness previousPR={previousPR} nextPR={nextPR} navigate={navigate} />
      </>,
    );
    press('.');
    expect(navigate).not.toHaveBeenCalled();
  });
});
