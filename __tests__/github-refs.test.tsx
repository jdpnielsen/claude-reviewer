import { describe, expect, it, vi } from 'vitest';

import { makeRefResolver } from '../app/prs/[id]/ref-resolver';
import type { CommitInfo, PRData } from '../app/prs/[id]/types';
import MarkdownContent from '../components/shared/markdown/MarkdownContent';
import { RefLinksContext } from '../components/shared/markdown/RefLinksContext';
import { PullRequestStatus } from '../lib/enum';
import { idCandidates, parseGitHubRemote, shortenGitHubUrl } from '../lib/github-refs';
import { fireEvent, render } from '../test-config/render';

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

const COMMIT: CommitInfo = {
  sha: '8bcc899a1e0f4c2b9d7a6e5f4c3b2a1908f7e6d5',
  shortSha: '8bcc899',
  message: 'Add a test for the environment values',
  body: '',
  author: 'A',
  date: '2026-12-18',
};

const LINKED_REFS: PRData['linkedRefs'] = {
  relocatedCommits: { d4a9bc136: COMMIT.sha },
  prs: [{ uuid: 'fm9u2jhf', title: 'Optimistic review', status: PullRequestStatus.Pending }],
  comments: [
    {
      uuid: 'jbj00lhh',
      pr_uuid: 'pr1',
      thread_uuid: 'c1thread',
      commit_sha: null,
      file_path: 'a.ts',
      content: 'Added a test\nmore',
    },
    {
      uuid: 'otherc01',
      pr_uuid: 'pr2',
      thread_uuid: 'otherc01',
      commit_sha: 'abc',
      file_path: 'b.ts',
      content: 'elsewhere',
    },
  ],
};

const resolveRef = makeRefResolver({
  prId: 'pr1',
  commits: [COMMIT],
  linkedRefs: LINKED_REFS,
  githubRepo: 'o/r',
});

describe('makeRefResolver', () => {
  it.each([
    ['8bcc899a1', '/prs/pr1?commit=8bcc899a1e0f4c2b9d7a6e5f4c3b2a1908f7e6d5', '8bcc899', true],
    ['d4a9bc136', '/prs/pr1?commit=8bcc899a1e0f4c2b9d7a6e5f4c3b2a1908f7e6d5', 'd4a9bc1', true],
    ['fm9u2jhf', '/prs/fm9u2jhf', 'fm9u2jhf', false],
    ['jbj00lhh', '/prs/pr1#comment-c1thread', 'jbj00lhh', false],
    ['otherc01', '/prs/pr2?commit=abc#comment-otherc01', 'otherc01', false],
    ['#7', 'https://github.com/o/r/issues/7', '#7', false],
    ['x/y#7', 'https://github.com/x/y/issues/7', 'x/y#7', false],
    [SHA, `https://github.com/o/r/commit/${SHA}`, '1f9cde2', true],
  ])('%s -> %s', (ref, href, text, code) => {
    expect(resolveRef(ref)).toMatchObject({ href, text, code });
  });

  it('shows the commit a rewritten commit became after its SHA', () => {
    expect(resolveRef('d4a9bc136')).toMatchObject({ text: 'd4a9bc1', rewrittenAs: '8bcc899' });
  });

  it('scrolls only to a comment on the same PR', () => {
    expect(resolveRef('jbj00lhh')?.commentUuid).toBe('c1thread');
    expect(resolveRef('otherc01')?.commentUuid).toBeUndefined();
  });

  it.each(['abcdef1', 'comments', '1234567', '8bcc89'])('leaves %s alone', (ref) => {
    expect(resolveRef(ref)).toBeNull();
  });

  it('links neither #7 nor an unknown full SHA without a GitHub repo', () => {
    const resolve = makeRefResolver({
      prId: 'pr1',
      commits: [],
      linkedRefs: { prs: [], comments: [], relocatedCommits: {} },
      githubRepo: null,
    });
    expect(resolve('#7')).toBeNull();
    expect(resolve(SHA)).toBeNull();
  });
});

describe('MarkdownContent githubRefs with RefLinksContext', () => {
  const onJumpToComment = vi.fn<(uuid: string) => void>();
  const renderMd = (md: string) =>
    render(
      <RefLinksContext value={{ resolveRef, onJumpToComment }}>
        <MarkdownContent githubRefs>{md}</MarkdownContent>
      </RefLinksContext>,
    ).container;

  it('links a short SHA of a PR commit in prose', () => {
    const link = renderMd('Added 8bcc899a1, after the commit').querySelector('a')!;
    expect(link.getAttribute('href')).toBe(`/prs/pr1?commit=${COMMIT.sha}`);
    expect(link.getAttribute('title')).toBe(COMMIT.message);
    expect(link.querySelector('code')?.textContent).toBe('8bcc899');
  });

  it('shows a rewritten commit as the SHA written, then the commit it became', () => {
    const link = renderMd('Fixed in d4a9bc136.').querySelector('a')!;
    expect(link.getAttribute('href')).toBe(`/prs/pr1?commit=${COMMIT.sha}`);
    expect([...link.querySelectorAll('code')].map((c) => c.textContent)).toEqual([
      'd4a9bc1',
      '8bcc899',
    ]);
    expect(link.querySelector('.ref-rewritten-as')?.textContent).toBe('→ 8bcc899');
  });

  it('links a reference written as code', () => {
    const link = renderMd('see `fm9u2jhf`').querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/prs/fm9u2jhf');
    expect(link.querySelector('code')?.textContent).toBe('fm9u2jhf');
  });

  it('links several references and keeps the text between them', () => {
    const container = renderMd('PR fm9u2jhf and #7, then comments.');
    expect([...container.querySelectorAll('a')].map((a) => a.textContent)).toEqual([
      'fm9u2jhf',
      '#7',
    ]);
    expect(container.textContent).toBe('PR fm9u2jhf and #7, then comments.');
  });

  it('leaves a reference inside a path, a word or a link alone', () => {
    const container = renderMd('src/8bcc899a1 and x8bcc899a1 and [8bcc899a1](https://e.com)');
    expect([...container.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      'https://e.com',
    ]);
  });

  it('jumps to a comment on this PR on a plain click', () => {
    const link = renderMd('see jbj00lhh').querySelector('a')!;
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link, { metaKey: true });
    expect(onJumpToComment).not.toHaveBeenCalled();
    fireEvent.click(link);
    expect(onJumpToComment).toHaveBeenCalledWith('c1thread');
  });
});

describe('parseGitHubRemote', () => {
  it.each([
    ['git@github.com:o/r.git', 'o/r'],
    ['https://github.com/o/r.git', 'o/r'],
    ['https://github.com/o/r', 'o/r'],
    ['ssh://git@github.com/o/my.repo.git\n', 'o/my.repo'],
    ['git@gitlab.com:o/r.git', null],
    ['/local/path/repo', null],
  ])('%s -> %s', (url, repo) => {
    expect(parseGitHubRemote(url)).toBe(repo);
  });
});

describe('idCandidates', () => {
  it('lists each 8-character word once', () => {
    expect(idCandidates(['fm9u2jhf and jbj00lhh', 'fm9u2jhf, src/abcdefgh, abcdefghi'])).toEqual([
      'fm9u2jhf',
      'jbj00lhh',
    ]);
  });
});
