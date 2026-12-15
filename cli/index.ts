import { Command, CommanderError } from 'commander';

import { getDatabase } from '../lib/database';
import packageJson from '../package.json';
import { register as registerAuthors } from './commands/authors';
import { register as registerComments } from './commands/comments';
import { register as registerMirror } from './commands/mirror';
import { register as registerPR } from './commands/pr';
import { register as registerReviewed } from './commands/reviewed';
import { register as registerServer } from './commands/server';
import { register as registerSkills } from './commands/skills';
import { register as registerWatch } from './commands/watch';
import { printCompletion, register as registerCompletion } from './completion';
import { CliExit } from './context';
import { printRaw } from './output';

export function buildProgram(): Command {
  const program = new Command('claude-reviewer')
    .description('Claude Reviewer - Local PR review system for Claude Code.')
    .version(packageJson.version)
    .showHelpAfterError()
    .exitOverride()
    .configureOutput({
      writeOut: (text) => printRaw(text.replace(/\n$/, '')),
      writeErr: (text) => process.stderr.write(text),
    })
    // Every command opens (and creates or migrates) the database first.
    .hook('preAction', () => {
      getDatabase();
    });

  registerPR(program);
  registerComments(program);
  registerReviewed(program);
  registerMirror(program);
  registerAuthors(program);
  registerSkills(program);
  registerServer(program);
  registerWatch(program);
  registerCompletion(program);

  // Subcommands inherit exitOverride and output settings only when they are
  // set before the subcommand is added, so apply them to every command now.
  const applyToAll = (command: Command) => {
    for (const sub of command.commands) {
      sub.exitOverride().showHelpAfterError();
      sub.configureOutput(program.configureOutput());
      applyToAll(sub);
    }
  };
  applyToAll(program);
  return program;
}

/** Run the CLI with `args` (without the node and script paths) and return
 * the exit code. */
export async function run(args: string[]): Promise<number> {
  const program = buildProgram();
  if (args[0] === '__complete') {
    // Called by the scripts `completion <shell>` prints, on every TAB.
    printCompletion(program, args[1] === '--' ? args.slice(2) : args.slice(1));
    return 0;
  }
  try {
    await program.parseAsync(args, { from: 'user' });
    return 0;
  } catch (error) {
    if (error instanceof CliExit) return error.code;
    if (error instanceof CommanderError) {
      // --help and --version end with exit code 0. Usage errors exit 2, as
      // they did with click.
      return error.exitCode === 0 ? 0 : 2;
    }
    throw error;
  }
}
