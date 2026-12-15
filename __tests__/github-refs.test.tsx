import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import MarkdownContent from '../components/shared/markdown/MarkdownContent';
import { shortenGitHubUrl } from '../lib/github-refs';

const SHA = '1f9cde2f063fb4dd7f38d1625a21d6d5c845b447';
const REPO = 'https://github.com/o/r';

describe('shortenGitHubUrl', () => {
  it.each([
    [`${REPO}/commit/${SHA}`, '1f9cde2', true],
    [`${REPO}/pull/7/commits/${SHA}`, '1f9cde2', true],
    [`${REPO}/compare/160513742..b92ea6284`, '1605137..b92ea62', true],
    [`${REPO}/compare/main...feature`, 'main...feature', true],
    [`${REPO}/pull/7`, '#7', false],
    [`${REPO}/issues/12`, '#12', false],
    [`${REPO}/pull/7#discussion_r4856581117`, '#7 (comment)', false],
    [`${REPO}/pull/7#issuecomment-99`, '#7 (comment)', false],
    [`${REPO}/pull/7#pullrequestreview-5`, '#7 (review)', false],
  ])('%s -> %s', (url, text, code) => {
    expect(shortenGitHubUrl(url)).toEqual({ text, code });
  });

  it.each([
    `${REPO}/pull/7/files`,
    `${REPO}/blob/main/README.md`,
    `${REPO}/pull/7#some-heading`,
    'https://example.com/o/r/pull/7',
    'not a url',
  ])('leaves %s alone', (url) => {
    expect(shortenGitHubUrl(url)).toBeNull();
  });
});

describe('MarkdownContent githubRefs', () => {
  const renderMd = (md: string, githubRefs = true) =>
    render(<MarkdownContent githubRefs={githubRefs}>{md}</MarkdownContent>).container;

  it('shortens a bare commit URL to a linked short SHA', () => {
    const link = renderMd(`see ${REPO}/commit/${SHA}`).querySelector('a')!;
    expect(link.textContent).toBe('1f9cde2');
    expect(link.getAttribute('href')).toBe(`${REPO}/commit/${SHA}`);
    expect(link.querySelector('code')?.getAttribute('title')).toBe(`${REPO}/commit/${SHA}`);
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it("keeps a markdown link's own text", () => {
    const link = renderMd(`[the split](${REPO}/commit/${SHA})`).querySelector('a')!;
    expect(link.textContent).toBe('the split');
  });

  it('shortens a bare SHA in prose', () => {
    const code = renderMd(`${SHA} does quite a bit`).querySelector('code')!;
    expect(code.textContent).toBe('1f9cde2');
    expect(code.getAttribute('title')).toBe(SHA);
  });

  it('shortens a discussion link inside emphasis', () => {
    const link = renderMd(`_From GitHub: ${REPO}/pull/7#discussion_r1_`).querySelector('a')!;
    expect(link.textContent).toBe('#7 (comment)');
  });

  it('leaves everything as written without githubRefs', () => {
    const container = renderMd(`${SHA} ${REPO}/pull/7`, false);
    expect(container.textContent).toBe(`${SHA} ${REPO}/pull/7`);
  });
});
