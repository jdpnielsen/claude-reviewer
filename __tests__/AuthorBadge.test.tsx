import { describe, expect, it } from 'vitest';

import AuthorBadge from '../components/pr/comments/AuthorBadge';
import { AuthorKind } from '../lib/enum';
import { render } from '../test-config/render';

describe('AuthorBadge', () => {
  it("marks an agent's comment as an AI review", () => {
    const { container } = render(
      <AuthorBadge comment={{ author: 'claude', author_kind: AuthorKind.Agent }} />,
    );
    expect(container.textContent).toBe('claude · AI review');
  });

  it("renders nothing for a human's comment", () => {
    const { container } = render(
      <AuthorBadge comment={{ author: 'Jo', author_kind: AuthorKind.Human }} />,
    );
    // The providers render the same markup around nothing at all, apart from
    // the ids Mantine generates.
    const html = (el: HTMLElement) => el.innerHTML.replace(/ id="[^"]*"/g, '');
    const { container: empty } = render(<></>);
    expect(html(container)).toBe(html(empty));
  });

  it('marks a comment mirrored from GitHub, linked to the original', () => {
    const { container } = render(
      <AuthorBadge
        comment={{
          author: 'github:octocat',
          author_kind: AuthorKind.Human,
          source_url: 'https://github.com/o/r/pull/7#discussion_r1',
        }}
      />,
    );
    expect(container.textContent).toBe('octocat · GitHub');
    expect(container.querySelector('a')?.getAttribute('href')).toBe(
      'https://github.com/o/r/pull/7#discussion_r1',
    );
  });

  it('marks a GitHub bot as GitHub, not as a local AI review', () => {
    const { container } = render(
      <AuthorBadge comment={{ author: 'github:copilot[bot]', author_kind: AuthorKind.Agent }} />,
    );
    expect(container.textContent).toBe('copilot[bot] · GitHub');
  });
});
