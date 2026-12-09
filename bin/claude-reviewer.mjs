#!/usr/bin/env node
// Entry point for the `claude-reviewer` command. Runs cli/index.ts through
// tsx, with this clone's tsconfig rather than one in the directory the
// command is run from.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
process.env.TSX_TSCONFIG_PATH = join(root, 'tsconfig.json');

// Node 24 releases before 24.20 print an ExperimentalWarning on the first
// use of node:sqlite. Drop that warning so it isn't printed on every command.
const emitWarning = process.emitWarning;
process.emitWarning = (warning, ...rest) => {
  if (String(warning).startsWith('SQLite is an experimental feature')) return;
  emitWarning.call(process, warning, ...rest);
};

// Imported only after TSX_TSCONFIG_PATH is set: tsx reads it on import.
await import('tsx');
const { run } = await import(join(root, 'cli', 'index.ts'));
process.exitCode = await run(process.argv.slice(2));
