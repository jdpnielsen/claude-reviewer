// @vitest-environment node
import { addReply, createPR, addComment, getAuthorByName } from '../../lib/database';
import { runCli } from './harness';

describe('authors', () => {
  test('list shows the seeded authors', async () => {
    const result = await runCli(['authors', 'list']);
    expect(result.code).toBe(0);
    expect(result.output).toContain('claude');
    expect(result.output).toContain('Authors');
  });

  test('add registers a new author', async () => {
    const result = await runCli(['authors', 'add', 'Alice', '--kind', 'human']);
    expect(result.code).toBe(0);
    expect(result.output).toBe("Registered human author 'Alice'\n");

    const list = await runCli(['authors', 'list']);
    expect(list.output).toContain('Alice');
  });

  test('add rejects a duplicate name', async () => {
    await runCli(['authors', 'add', 'Bob', '--kind', 'human']);
    const result = await runCli(['authors', 'add', 'bob', '--kind', 'human']);
    expect(result.code).toBe(1);
    expect(result.output).toBe('Error: An author named "bob" already exists\n');
  });

  test('add requires --kind', async () => {
    const result = await runCli(['authors', 'add', 'Zed']);
    expect(result.code).toBe(2);
  });

  test('edit updates the name', async () => {
    await runCli(['authors', 'add', 'Carol', '--kind', 'human']);
    const result = await runCli(['authors', 'edit', 'Carol', '--name', 'Caroline']);
    expect(result.code).toBe(0);
    expect(result.output).toBe("Updated author 'Caroline'\n");

    const list = await runCli(['authors', 'list']);
    expect(list.output).toContain('Caroline');
  });

  test('edit updates the email and keeps the name', async () => {
    await runCli(['authors', 'add', 'Carol', '--kind', 'human']);
    await runCli(['authors', 'edit', 'carol', '--email', 'c@example.com']);
    const author = getAuthorByName('Carol')!;
    expect([author.name, author.email]).toEqual(['Carol', 'c@example.com']);
  });

  test('edit of an unknown author exits 1', async () => {
    const result = await runCli(['authors', 'edit', 'Nobody', '--name', 'X']);
    expect(result.code).toBe(1);
    expect(result.output).toBe("Error: Unknown author 'Nobody'\n");
  });

  test('remove deletes an unreferenced author', async () => {
    await runCli(['authors', 'add', 'Dave', '--kind', 'human']);
    const result = await runCli(['authors', 'remove', 'Dave']);
    expect(result.code).toBe(0);
    expect(result.output).toBe("Removed author 'Dave'\n");

    const list = await runCli(['authors', 'list']);
    expect(list.output).not.toContain('Dave');
  });

  test('remove refuses the default author', async () => {
    const result = await runCli(['authors', 'remove', 'claude']);
    expect(result.code).toBe(1);
    expect(result.output).toBe(
      `Error: Cannot delete "claude" - it's the current default agent. Set a different default first.\n`,
    );
  });

  test('remove refuses an author with replies', async () => {
    await runCli(['authors', 'add', 'Frank', '--kind', 'human']);
    const prUuid = createPR('/tmp/repo', 'T', 'main', 'feature', 'a', 'b', '');
    const commentUuid = addComment(prUuid, 'file.py', 1, 'a comment');
    addReply(commentUuid, 'a reply', { authorId: getAuthorByName('Frank')!.id });

    const result = await runCli(['authors', 'remove', 'Frank']);
    expect(result.code).toBe(1);
    expect(result.output).toBe('Error: Cannot delete "Frank" - referenced by 1 reply\n');
  });

  test('set-default repoints the default', async () => {
    await runCli(['authors', 'add', 'Erin', '--kind', 'human']);
    const result = await runCli(['authors', 'set-default', 'Erin']);
    expect(result.code).toBe(0);
    expect(result.output).toBe("'Erin' is now the default human\n");

    const list = await runCli(['authors', 'list']);
    const erinRow = list.output.split('\n').find((line) => line.includes('Erin'));
    expect(erinRow).toMatch(/yes$/);
  });
});
