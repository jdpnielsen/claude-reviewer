import { type Command, Option } from 'commander';

import {
  type Author,
  createAuthor,
  deleteAuthor,
  getAuthorByName,
  getDefaultAgentAuthor,
  getDefaultHumanAuthor,
  listAuthors,
  setDefaultAuthor,
  updateAuthor,
} from '../../lib/database';
import { AuthorKind } from '../../lib/enum';
import { fail } from '../context';
import { escape, print, table } from '../output';

/** The author with this name (case-insensitive), or print
 * `Error: Unknown author '<name>'` and exit 1. */
function requireAuthor(name: string): Author {
  const author = getAuthorByName(name);
  if (!author) fail(`Unknown author '${escape(name)}'`);
  return author;
}

/** Run `action`, printing an Error it throws as `Error: <message>` and
 * exiting 1, as the Python commands did for a ValueError. */
function orFail<T>(action: () => T): T {
  try {
    return action();
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    fail(escape(e.message));
  }
}

export function register(program: Command): void {
  const authors = program
    .command('authors')
    .description('Manage registered reviewer/agent identities.');

  authors
    .command('list')
    .description('List all registered authors.')
    .action(() => {
      const allAuthors = listAuthors();
      const defaultHuman = getDefaultHumanAuthor();
      const defaultAgent = getDefaultAgentAuthor();
      const rows = allAuthors.map((author) => {
        const isDefault =
          author.kind === AuthorKind.Human
            ? author.id === defaultHuman.id
            : author.id === defaultAgent.id;
        return [
          `[cyan]${author.kind}[/cyan]`,
          escape(author.name),
          `[dim]${escape(author.email || '-')}[/dim]`,
          isDefault ? '[green]yes[/green]' : '',
        ];
      });
      table(
        'Authors',
        [{ header: 'Kind' }, { header: 'Name' }, { header: 'Email' }, { header: 'Default' }],
        rows,
      );
    });

  authors
    .command('add')
    .description('Register a new author.')
    .argument('<name>')
    .addOption(
      new Option('--kind <kind>', 'Author kind')
        .choices([AuthorKind.Human, AuthorKind.Agent])
        .makeOptionMandatory(),
    )
    .option('--email <email>', 'Optional email')
    .action((name: string, options: { kind: AuthorKind; email?: string }) => {
      const author = orFail(() => createAuthor(options.kind, name, options.email ?? null));
      print(`[green]Registered ${author.kind} author '${escape(author.name)}'[/green]`);
    });

  authors
    .command('edit')
    .description("Edit an existing author's name/email.")
    .argument('<name>')
    .option('--name <name>', 'New name')
    .option('--email <email>', 'New email')
    .action((name: string, options: { name?: string; email?: string }) => {
      const author = requireAuthor(name);
      const updated = orFail(() =>
        updateAuthor(author.id, { name: options.name, email: options.email }),
      );
      print(`[green]Updated author '${escape(updated.name)}'[/green]`);
    });

  authors
    .command('remove')
    .description('Remove an author (refuses if referenced or the current default).')
    .argument('<name>')
    .action((name: string) => {
      const author = requireAuthor(name);
      orFail(() => deleteAuthor(author.id));
      print(`[green]Removed author '${escape(author.name)}'[/green]`);
    });

  authors
    .command('set-default')
    .description('Make an author the default for its kind.')
    .argument('<name>')
    .action((name: string) => {
      const author = requireAuthor(name);
      setDefaultAuthor(author.id);
      print(`[green]'${escape(author.name)}' is now the default ${author.kind}[/green]`);
    });
}
