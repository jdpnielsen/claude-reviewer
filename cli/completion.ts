import { execFileSync } from 'child_process';
import fs from 'fs';
import { Argument, Option, type Command } from 'commander';

import { getCommentsWithReplies, listAuthors, listPRs } from '../lib/database';
import { PullRequestStatus } from '../lib/enum';
import { availableSkills } from './commands/skills';
import { getCwd } from './context';
import { printRaw } from './output';

/**
 * Shell completion. The scripts `completion <shell>` prints call
 * `claude-reviewer __complete -- <words>`, where <words> are the words after
 * `claude-reviewer` up to and including the one being completed (possibly
 * empty). It prints one candidate per line as `value<TAB>description`, or
 * a single `:files` / `:dirs` line to have the shell complete paths instead.
 * The shell filters the candidates by what has been typed.
 */

export interface Candidate {
  value: string;
  description?: string;
}

export type Completion = Candidate[] | ':files' | ':dirs';

/** The first line of `text`, cut to `max` characters. */
function summary(text: string, max = 60): string {
  const line = text.trim().split('\n')[0] ?? '';
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function git(args: string[]): string {
  return execFileSync('git', args, {
    cwd: getCwd(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

/** Open PRs, those of the repo the shell is in first (all repos' if none). */
function prCandidates(): Candidate[] {
  let repoPath: string | undefined;
  try {
    repoPath = fs.realpathSync(git(['rev-parse', '--show-toplevel']).trim());
  } catch {
    // Not in a git repo: offer every repo's PRs.
  }
  const open = (prs: ReturnType<typeof listPRs>) =>
    prs.filter((pr) => pr.status !== PullRequestStatus.Closed);
  let prs = repoPath ? open(listPRs({ repoPath, limit: 100 })) : [];
  if (prs.length === 0) prs = open(listPRs({ limit: 100 }));
  return prs.map((pr) => ({ value: pr.uuid, description: summary(pr.title) }));
}

/** The comments of PR `prId`, and their replies when `withReplies`. */
function commentCandidates(prId: string | undefined, withReplies: boolean): Candidate[] {
  if (!prId) return [];
  const candidates: Candidate[] = [];
  for (const { comment, replies } of getCommentsWithReplies(prId)) {
    const where = comment.file_path ? `${comment.file_path}:${comment.line_number} ` : '';
    candidates.push({ value: comment.uuid, description: summary(where + comment.content) });
    if (withReplies) {
      for (const reply of replies) {
        candidates.push({
          value: reply.uuid,
          description: summary(`reply by ${reply.author}: ${reply.content}`),
        });
      }
    }
  }
  return candidates;
}

function authorCandidates(withSentinels: boolean): Candidate[] {
  const authors: Candidate[] = listAuthors().map((a) => ({ value: a.name, description: a.kind }));
  if (!withSentinels) return authors;
  const sentinels = [
    { value: 'me', description: 'the default human author' },
    { value: 'claude', description: 'the default agent author' },
  ];
  return [...sentinels, ...authors.filter((a) => !sentinels.some((s) => s.value === a.value))];
}

function branchCandidates(): Candidate[] {
  try {
    return git(['for-each-ref', '--format=%(refname:short)', 'refs/heads'])
      .split('\n')
      .filter(Boolean)
      .map((value) => ({ value }));
  } catch {
    return [];
  }
}

/** Values for `option`'s argument. */
function optionValues(option: Option): Completion {
  if (option.argChoices) return option.argChoices.map((value) => ({ value }));
  switch (option.long) {
    case '--author':
      return authorCandidates(true);
    case '--base':
    case '--head':
      return branchCandidates();
    case '--repo':
      return ':dirs';
    case '--line':
      return ':files';
    default:
      return [];
  }
}

/** Values for positional argument `name` of `command`, given the positional
 * arguments before it. */
function argumentValues(command: Command, arg: Argument, positionals: string[]): Completion {
  if (arg.argChoices) return arg.argChoices.map((value) => ({ value }));
  switch (arg.name()) {
    case 'pr_id':
      return prCandidates();
    case 'comment_uuid':
      return commentCandidates(positionals[0], false);
    case 'item_uuid':
      return commentCandidates(positionals[0], true);
    case 'name':
      return command.parent?.name() === 'authors' ? authorCandidates(false) : [];
    case 'names':
      return command.parent?.name() === 'skills'
        ? availableSkills().map((value) => ({ value }))
        : [];
    case 'source':
      return ':files';
    default:
      return [];
  }
}

function findOption(command: Command, flag: string): Option | undefined {
  const help = command.createHelp();
  return help.visibleOptions(command).find((o) => o.long === flag || o.short === flag);
}

function subcommands(command: Command): Command[] {
  return command.createHelp().visibleCommands(command);
}

/** The candidates for the last of `words`, the words typed after
 * `claude-reviewer`. */
export function complete(program: Command, words: string[]): Completion {
  const current = words.at(-1) ?? '';
  let command = program;
  let positionals: string[] = [];
  let pending: Option | null = null;
  let helpFor = false;
  let afterDashDash = false;
  const used = new Set<Option>();

  for (const word of words.slice(0, -1)) {
    if (pending) {
      pending = null;
      continue;
    }
    if (word === '--') {
      afterDashDash = true;
      continue;
    }
    if (word.startsWith('-') && word.length > 1 && !afterDashDash) {
      const [flag, inline] = word.startsWith('--') ? word.split(/=(.*)/) : [word];
      const option = findOption(command, flag);
      if (option) {
        used.add(option);
        if ((option.required || option.optional) && inline === undefined) pending = option;
      }
      continue;
    }
    if (positionals.length === 0 && !afterDashDash) {
      const sub = command.commands.find((c) => c.name() === word || c.aliases().includes(word));
      if (sub) {
        command = sub;
        used.clear();
        continue;
      }
      if (word === 'help' && command.commands.length > 0) {
        helpFor = true;
        continue;
      }
    }
    positionals.push(word);
  }

  if (pending) return optionValues(pending);
  if (helpFor) {
    return positionals.length === 0
      ? subcommands(command)
          .filter((c) => c.name() !== 'help')
          .map((c) => ({ value: c.name(), description: summary(c.description()) }))
      : [];
  }

  if (current.startsWith('-') && !afterDashDash) {
    if (current.startsWith('--') && current.includes('=')) return [];
    return command
      .createHelp()
      .visibleOptions(command)
      .filter((o) => !used.has(o) || o.variadic)
      .map((o) => ({ value: (o.long ?? o.short)!, description: summary(o.description) }));
  }

  if (positionals.length === 0 && command.commands.length > 0) {
    return subcommands(command).map((c) => ({
      value: c.name(),
      description: summary(c.description()),
    }));
  }

  const args = command.registeredArguments;
  const arg = args[positionals.length] ?? (args.at(-1)?.variadic ? args.at(-1) : undefined);
  if (!arg) return [];
  return argumentValues(command, arg, positionals);
}

/** Print `complete(program, words)` in the format the shell scripts read. */
export function printCompletion(program: Command, words: string[]): void {
  let result: Completion;
  try {
    result = complete(program, words);
  } catch {
    // Never print an error into the user's command line.
    result = [];
  }
  if (typeof result === 'string') {
    printRaw(result);
    return;
  }
  const lines = result.map((c) =>
    c.description ? `${c.value}\t${c.description.replace(/[\t\n]/g, ' ')}` : c.value,
  );
  if (lines.length > 0) printRaw(lines.join('\n'));
}

const ZSH_SCRIPT = `#compdef claude-reviewer
# zsh completion for claude-reviewer.

_claude_reviewer() {
  local -a lines described
  local line value desc
  lines=("\${(@f)$(claude-reviewer __complete -- "\${(@)words[2,CURRENT]}" 2>/dev/null)}")
  case "\${lines[1]}" in
    :files) _files; return ;;
    :dirs) _files -/; return ;;
  esac
  for line in "\${lines[@]}"; do
    [[ -z "$line" ]] && continue
    value="\${line%%$'\\t'*}"
    if [[ "$line" == *$'\\t'* ]]; then desc="\${line#*$'\\t'}"; else desc=""; fi
    value="\${value//:/\\\\:}"
    if [[ -n "$desc" ]]; then described+=("$value:$desc"); else described+=("$value"); fi
  done
  (( \${#described} )) && _describe -V 'claude-reviewer' described
}

if [[ "\${funcstack[1]}" == _claude_reviewer ]]; then
  _claude_reviewer "$@"
else
  compdef _claude_reviewer claude-reviewer
fi
`;

const BASH_SCRIPT = `# bash completion for claude-reviewer.

_claude_reviewer() {
  local cur="\${COMP_WORDS[COMP_CWORD]}"
  local words=() i
  for ((i = 1; i <= COMP_CWORD; i++)); do words+=("\${COMP_WORDS[i]}"); done
  local IFS=$'\\n'
  local lines
  lines=($(claude-reviewer __complete -- "\${words[@]}" 2>/dev/null))
  case "\${lines[0]}" in
    :files) COMPREPLY=($(compgen -f -- "$cur")); compopt -o filenames 2>/dev/null; return ;;
    :dirs) COMPREPLY=($(compgen -d -- "$cur")); compopt -o filenames 2>/dev/null; return ;;
  esac
  local values=() line
  for line in "\${lines[@]}"; do values+=("\${line%%$'\\t'*}"); done
  local match
  COMPREPLY=()
  for match in $(compgen -W "\${values[*]}" -- "$cur"); do
    COMPREPLY+=("$(printf '%q' "$match")")
  done
}

complete -F _claude_reviewer claude-reviewer
`;

export const COMPLETION_SCRIPTS: Record<string, string> = { zsh: ZSH_SCRIPT, bash: BASH_SCRIPT };

export function register(program: Command): void {
  program
    .command('completion')
    .description(
      'Print a shell completion script.\n\n' +
        'zsh: add `source <(claude-reviewer completion zsh)` to ~/.zshrc, after compinit.\n' +
        'bash: add `source <(claude-reviewer completion bash)` to ~/.bashrc.',
    )
    .addArgument(new Argument('<shell>').choices(Object.keys(COMPLETION_SCRIPTS)))
    .action((shell: string) => {
      printRaw(COMPLETION_SCRIPTS[shell]);
    });
}
