import fs from 'fs';
import os from 'os';
import path from 'path';
import { Option, type Command } from 'commander';

import { REPO_ROOT, confirm, exit, resolveRepo } from '../context';
import { escape, print, table } from '../output';

/**
 * The Claude Code skills bundled with claude-reviewer, e.g.
 * skills/claude-reviewer/SKILL.md.
 */
export const SKILLS_DIR = path.join(REPO_ROOT, 'skills');

/** Names of the bundled skills, sorted. */
export function availableSkills(): string[] {
  if (!fs.statSync(SKILLS_DIR, { throwIfNoEntry: false })?.isDirectory()) return [];
  return fs
    .readdirSync(SKILLS_DIR)
    .filter((name) => fs.existsSync(path.join(SKILLS_DIR, name, 'SKILL.md')))
    .sort();
}

/** Parse the (flat, single-line values) YAML frontmatter of a SKILL.md file. */
function skillFrontmatter(skillDir: string): Record<string, string> {
  const text = fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf-8');
  if (!text.startsWith('---')) return {};
  const end = text.indexOf('---', 3);
  const frontmatter = end === -1 ? text.slice(3) : text.slice(3, end);
  const result: Record<string, string> = {};
  for (const line of frontmatter.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon !== -1) result[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return result;
}

export function register(program: Command): void {
  const skills = program
    .command('skills')
    .description('Manage the Claude Code skills that teach Claude the claude-reviewer workflow.');

  skills
    .command('list')
    .description('List the Claude Code skills bundled with this claude-reviewer install.')
    .action(() => {
      const available = availableSkills();
      if (available.length === 0) {
        print('[dim]No bundled skills found[/dim]');
        return;
      }
      table(
        'Bundled Skills',
        [{ header: 'Name' }, { header: 'Description' }],
        available.map((name) => [
          `[cyan]${escape(name)}[/cyan]`,
          escape(skillFrontmatter(path.join(SKILLS_DIR, name)).description ?? ''),
        ]),
      );
    });

  skills
    .command('install')
    .description(
      "Install claude-reviewer's Claude Code skills so Claude knows the review workflow.\n\n" +
        'Installs all bundled skills by default. Pass one or more names to install a subset, ' +
        'e.g. `claude-reviewer skills install claude-reviewer`.\n\n' +
        '--scope user (default) installs to ~/.claude/skills, applying to every project. ' +
        '--scope project installs to <repo>/.claude/skills, applying to this repo only.',
    )
    .argument('[names...]')
    .addOption(
      new Option(
        '--scope <scope>',
        'Install to ~/.claude/skills (user) or <repo>/.claude/skills (project)',
      )
        .choices(['user', 'project'])
        .default('user'),
    )
    .option('-r, --repo <path>', 'Project root when --scope=project', '.')
    .option('-f, --force', 'Overwrite an already-installed skill')
    .action(async (names: string[], options: { scope: string; repo: string; force?: boolean }) => {
      const available = availableSkills();
      if (available.length === 0) {
        print('[red]Error: no bundled skills found in this install[/red]');
        exit(1);
      }

      const targets = names.length > 0 ? names : available;
      const unknown = targets.filter((name) => !available.includes(name));
      if (unknown.length > 0) {
        print(`[red]Error: unknown skill(s): ${escape(unknown.join(', '))}[/red]`);
        print(`[dim]Available: ${escape(available.join(', '))}[/dim]`);
        exit(1);
      }

      const destRoot =
        options.scope === 'user'
          ? path.join(os.homedir(), '.claude', 'skills')
          : path.join(resolveRepo(options.repo), '.claude', 'skills');
      fs.mkdirSync(destRoot, { recursive: true });

      const installed: string[] = [];
      for (const name of targets) {
        const dest = path.join(destRoot, name);
        if (fs.existsSync(dest)) {
          if (
            !options.force &&
            !(await confirm(
              `'${escape(name)}' is already installed at ${escape(dest)} — overwrite?`,
              '--force',
            ))
          ) {
            print(`[dim]Skipped ${escape(name)}[/dim]`);
            continue;
          }
          fs.rmSync(dest, { recursive: true, force: true });
        }
        fs.cpSync(path.join(SKILLS_DIR, name), dest, { recursive: true });
        print(`[green]Installed ${escape(name)}[/green] -> ${escape(dest)}`);
        installed.push(name);
      }

      if (installed.length > 0) {
        print(
          '\n[dim]Restart Claude Code (or start a new session) to pick up the new skill(s).[/dim]',
        );
      }
    });
}
