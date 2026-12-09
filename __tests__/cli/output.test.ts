// @vitest-environment node
import { renderMarkup, visibleLength } from '../../cli/output';

describe('renderMarkup', () => {
  test('removes tags when not styling', () => {
    expect(renderMarkup('[red]Error: x[/red] and [bold green]ok[/bold green]', false)).toBe(
      'Error: x and ok',
    );
  });

  test('keeps brackets that are not tags', () => {
    expect(renderMarkup('a.py:1 [0123456] [1, 2] []', false)).toBe('a.py:1 [0123456] [1, 2] []');
  });

  test('prints an escaped bracket literally', () => {
    expect(renderMarkup('[dim]\\[old-side][/dim]', false)).toBe('[old-side]');
  });

  test('styles text with ANSI codes when styling', () => {
    const styled = renderMarkup('[red]x[/red]', true);
    expect(styled).toContain('\u001b[');
    expect(styled).toContain('x');
  });

  test('maps the status hex colors to named colors', () => {
    expect(renderMarkup('[#3fb950]approved[/#3fb950]', true)).toBe(
      renderMarkup('[green]approved[/green]', true),
    );
  });

  test('closes the last tag with [/]', () => {
    expect(renderMarkup('[red]a[/] b', true)).toBe(renderMarkup('[red]a[/red] b', true));
  });
});

describe('visibleLength', () => {
  test('counts only the visible text', () => {
    expect(visibleLength('[cyan]abc[/cyan] \\[x]')).toBe(7);
  });
});
