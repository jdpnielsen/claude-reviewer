// @vitest-environment node
import { addComment, addReply, createPR, getAuthorByName } from '../../lib/database';
import { git, makeRepo, runCli } from './harness';

/** The values `__complete` prints for `words`, without descriptions. */
async function values(words: string[], cwd?: string): Promise<string[]> {
  const result = await runCli(['__complete', '--', ...words], { cwd });
  expect(result.code).toBe(0);
  return result.output
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('\t')[0]);
}

describe('completion', () => {
  test('lists the top-level commands with descriptions', async () => {
    const result = await runCli(['__complete', '--', '']);
    expect(result.output).toContain('create\tCreate a new PR for review.\n');
    const names = await values(['']);
    expect(names).toEqual(expect.arrayContaining(['list', 'comment', 'authors', 'completion']));
    expect(names).not.toContain('__complete');
  });

  test('lists subcommands of a command group', async () => {
    expect(await values(['authors', ''])).toEqual(
      expect.arrayContaining(['list', 'add', 'edit', 'remove', 'set-default']),
    );
  });

  test('lists the options of a command, leaving out ones already given', async () => {
    const options = await values(['close', 'abc', '--merged', '-']);
    expect(options).toEqual(expect.arrayContaining(['--delete-branch', '--yes', '--repo']));
    expect(options).not.toContain('--merged');
  });

  test('lists the choices of an option', async () => {
    expect(await values(['list', '-s', ''])).toEqual([
      'pending',
      'approved',
      'changes_requested',
      'merged',
      'closed',
    ]);
    expect(await values(['comment', 'x', '--mode', ''])).toContain('discuss');
  });

  test('lists the choices of an argument', async () => {
    expect(await values(['completion', ''])).toEqual(['zsh', 'bash']);
  });

  test('asks the shell for paths where the value is a path', async () => {
    expect(await values(['update', 'x', '--repo', ''])).toEqual([':dirs']);
    expect(await values(['comment', 'x', '-l', ''])).toEqual([':files']);
  });

  test('lists open PRs of the current repo for a PR id', async () => {
    const repo = makeRepo();
    const open = createPR(repo, 'Open PR', 'main', 'feature', 'a', 'b', '');
    const other = createPR('/elsewhere', 'Other PR', 'main', 'feature', 'a', 'b', '');

    const result = await runCli(['__complete', '--', 'show', ''], { cwd: repo });
    expect(result.output).toBe(`${open}\tOpen PR\n`);
    expect(await values(['show', ''])).toEqual(expect.arrayContaining([open, other]));
  });

  test('lists the comments of the PR given before a comment id', async () => {
    const pr = createPR('/tmp/repo', 'T', 'main', 'feature', 'a', 'b', '');
    const comment = addComment(pr, 'file.py', 3, 'a comment');
    const reply = addReply(comment, 'a reply', { authorId: getAuthorByName('claude')!.id });

    const result = await runCli(['__complete', '--', 'reply', pr, '']);
    expect(result.output).toBe(`${comment}\tfile.py:3 a comment\n`);
    expect(await values(['edit', pr, ''])).toEqual([comment, reply]);
  });

  test('lists authors and branches', async () => {
    await runCli(['authors', 'add', 'Alice', '--kind', 'human']);
    expect(await values(['authors', 'set-default', ''])).toContain('Alice');
    const authors = await values(['comment', 'x', '--author', '']);
    expect(authors.slice(0, 2)).toEqual(['me', 'claude']);
    expect(authors.filter((a) => a === 'claude')).toHaveLength(1);

    const repo = makeRepo();
    git(repo, ['branch', 'feature']);
    expect(await values(['create', '-b', ''], repo)).toEqual(['feature', 'main']);
  });

  test('lists the bundled skills', async () => {
    expect(await values(['skills', 'install', ''])).toEqual(
      expect.arrayContaining(['claude-reviewer', 'claude-reviewer-always']),
    );
  });

  test('prints nothing after an unknown command', async () => {
    expect(await values(['nope', ''])).toEqual([]);
  });

  test('completion prints a script for each shell', async () => {
    const zsh = await runCli(['completion', 'zsh']);
    expect(zsh.code).toBe(0);
    expect(zsh.output).toContain('compdef _claude_reviewer claude-reviewer');
    const bash = await runCli(['completion', 'bash']);
    expect(bash.output).toContain('complete -F _claude_reviewer claude-reviewer');
    expect((await runCli(['completion', 'fish'])).code).toBe(2);
  });
});
