/**
 * Tests for the PR description's two-line clamp. Spoiler does the clamping, so
 * what's verifiable here is the decision around it: whether the toggle is
 * offered at all (only when something is actually hidden), that toggling
 * expands and collapses it, and that collapsing hides nothing from the DOM.
 *
 * jsdom does no layout, and Spoiler measures its content through
 * ResizeObserver. Each test replaces ResizeObserver with one that reports a
 * fixed content height, standing in for "content taller than the clamp" or
 * "content that fits".
 */
import { render, screen, fireEvent } from '../test-config/render';
import CollapsibleDescription, {
  CLAMP_HEIGHT,
} from '@/components/pr/conversation/CollapsibleDescription';

const LONG_DESCRIPTION = [
  'A one-line summary that survives the clamp.',
  '',
  '## Details',
  '',
  'Everything under here is what the toggle reveals.',
].join('\n');

/** Stand in for layout: every observed element reports this height. */
function stubContentHeight(height: number) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private callback: ResizeObserverCallback) {}
      observe(target: Element) {
        const size = [{ blockSize: height, inlineSize: 600 }];
        this.callback(
          [{ target, contentRect: { height, width: 600 }, borderBoxSize: size } as never],
          this as never,
        );
      }
      unobserve() {}
      disconnect() {}
    },
  );
}

const region = () => screen.getByRole('region');
// Whether the region is cut to CLAMP_HEIGHT. Spoiler sets max-height to
// calc(<rem> * var(--mantine-scale)), which toHaveStyle does not parse.
const clamped = () => region().style.maxHeight.includes(`${CLAMP_HEIGHT / 16}rem`);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CollapsibleDescription', () => {
  test('a description that fits gets no toggle and is not faded', async () => {
    stubContentHeight(CLAMP_HEIGHT - 10);

    const { container } = render(<CollapsibleDescription description="Short and done." />);
    await screen.findByText('Short and done.');

    expect(screen.queryByRole('button')).toBeNull();
    // The fade applies only under data-has-spoiler.
    expect(container.querySelector('[data-has-spoiler]')).toBeNull();
  });

  test('a taller description starts collapsed behind a Show more toggle', async () => {
    stubContentHeight(200);

    render(<CollapsibleDescription description={LONG_DESCRIPTION} />);

    expect(await screen.findByRole('button', { name: /show more/i })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(clamped()).toBe(true);
  });

  test('Show more expands it and turns into Show less', async () => {
    stubContentHeight(200);

    render(<CollapsibleDescription description={LONG_DESCRIPTION} />);
    fireEvent.click(await screen.findByRole('button', { name: /show more/i }));

    expect(screen.getByRole('button', { name: /show less/i })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(clamped()).toBe(false);
  });

  test('Show less collapses it again', async () => {
    stubContentHeight(200);

    render(<CollapsibleDescription description={LONG_DESCRIPTION} />);
    fireEvent.click(await screen.findByRole('button', { name: /show more/i }));
    fireEvent.click(screen.getByRole('button', { name: /show less/i }));

    expect(screen.getByRole('button', { name: /show more/i })).toBeInTheDocument();
    expect(clamped()).toBe(true);
  });

  test('collapsing hides the overflow visually, not from the DOM', async () => {
    stubContentHeight(200);

    render(<CollapsibleDescription description={LONG_DESCRIPTION} />);
    await screen.findByRole('button', { name: /show more/i });

    // Never unmounted, so find-in-page and screen readers still reach it.
    expect(screen.getByRole('heading', { name: 'Details' })).toBeInTheDocument();
    expect(screen.getByText(/what the toggle reveals/)).toBeInTheDocument();
  });
});
