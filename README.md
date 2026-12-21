# Claude Reviewer

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

A local PR review system designed for AI-assisted development with Claude Code. Create pull requests, review diffs with inline comments, and manage code reviews—all without leaving your local environment or pushing to GitHub.

## Why Claude Reviewer?

When working with Claude Code on complex changes, you need a way to:

- **Review AI-generated code** before merging into your main branch
- **Leave inline comments** on specific lines for Claude to address
- **Track review status** across multiple iterations
- **Maintain a clean git history** with proper PR workflow

Claude Reviewer bridges the gap between local development and GitHub-style code review.

## Installation

The CLI and the web UI both run from a clone of this repository. You need git
and Node.js 24+. This repo pins its `pnpm` version via
[Corepack](https://nodejs.org/api/corepack.html).

```bash
git clone https://github.com/jdpnielsen/claude-reviewer.git
cd claude-reviewer

# Enable Corepack and install the pinned pnpm version (one-time, per machine)
corepack enable
corepack install

# Install dependencies
pnpm install

# Put pnpm's global bin directory on your PATH (one-time, per machine;
# restart your shell afterwards)
pnpm setup

# Install the claude-reviewer command, linked to this clone
pnpm add -g link:.

# Build and start the web UI
claude-reviewer serve
```

`pnpm add -g link:.` links the global `claude-reviewer` command to this clone,
so it runs whatever code the clone has checked out. To uninstall it, run
`pnpm remove -g claude-reviewer`. If an older `claude-reviewer` (such as a `pipx`
install) comes first on your PATH, uninstall that one first.

`serve` runs the web app in the clone the CLI runs from. It builds the app on
first run, then serves it on port 41729.

### Updating

The command runs this clone's code directly, so there's nothing to reinstall:

```bash
git pull
pnpm install           # if dependencies changed
rm -rf .next           # if the web app changed; serve rebuilds it
claude-reviewer skills install   # if the bundled skills changed
```

### Shell Completion

`claude-reviewer completion` prints a script that completes commands, options and
their values on TAB, including PR IDs, comment IDs, authors and branches. Load it
from your shell's startup file:

```bash
# zsh: in ~/.zshrc, after compinit
source <(claude-reviewer completion zsh)

# bash: in ~/.bashrc
source <(claude-reviewer completion bash)
```

PR IDs come from the open PRs of the repository you're in, or from every
repository's when it has none.

### Claude Code Skills (Optional)

Teach Claude the review workflow directly, instead of pasting CLI instructions into
every project's `CLAUDE.md`:

```bash
claude-reviewer skills install
```

See [Teaching Claude the workflow with Skills](#teaching-claude-the-workflow-with-skills)
below for what this installs.

## Quick Start

### 1. Create a PR

From your project directory, on a feature branch:

```bash
claude-reviewer create --title "Add authentication system"

# Output:
# PR #a1b2c3d4 created successfully
# Review URL: http://localhost:41729/prs/a1b2c3d4
```

### 2. Review in the Web UI

Open the review URL to:
- View the diff with syntax highlighting
- Add inline comments on any line
- Approve or request changes

### 3. Address Feedback

When you (or Claude) need to address review comments:

```bash
# Check comments
claude-reviewer comments a1b2c3d4

# Output:
# [src/auth.py:42] Add error handling for invalid tokens
# [src/auth.py:87] Consider using a constant for the expiry time

# After making fixes
git commit -m "Address review feedback"
claude-reviewer update a1b2c3d4
```

### 4. Merge on GitHub, Then Close

claude-reviewer never merges a branch. Once the PR is approved, push the branch,
merge it on GitHub (or wherever the project merges), then close the local PR:

```bash
# Check status
claude-reviewer status a1b2c3d4
# Output: approved

# Push the branch and open/merge the PR on GitHub
git push -u origin feature/auth

# Once it has landed, record it as merged and delete the local branch
claude-reviewer close a1b2c3d4 --merged --delete-branch
```

PRs stacked on a closed PR move to its base branch. With `--merged` they are
rebased onto that branch, leaving out the closed PR's commits, so a squash merge
on GitHub works too. The PR page's **Close** menu does the same as
**Close as merged** or **Close without merging**, with a
**Delete branch** checkbox (on by default).

## Architecture

```
                    ┌─────────────────┐
                    │   Web Browser   │
                    │ localhost:41729 │
                    └────────┬────────┘
                             │
         ┌───────────────────┼───────────────────┐
         │                   │                   │
         v                   v                   v
┌─────────────────┐  ┌──────────────┐  ┌─────────────────┐
│  claude-reviewer │  │   Next.js    │  │   Claude Code   │
│      CLI        │  │   Web App    │  │   (via CLI)     │
└────────┬────────┘  └──────┬───────┘  └────────┬────────┘
         │                  │                   │
         └──────────────────┼───────────────────┘
                            │
                   ┌────────▼────────┐
                   │     SQLite      │
                   │   ~/.claude-    │
                   │ reviewer/data.db│
                   └─────────────────┘
```

## CLI Reference

| Command | Description |
|---------|-------------|
| `claude-reviewer create -t "Title"` | Create a new PR for the current branch; stacks it on an open PR when the branch was cut from that PR's branch |
| `claude-reviewer list` | List all PRs, nesting stacked PRs under their parent, with whether each open PR's branch is pushed and in sync with its remote-tracking branch |
| `claude-reviewer status <id>` | Check PR status (pending/approved/changes_requested) |
| `claude-reviewer comments <id> [--unresolved \| --awaiting-agent \| --awaiting-human]` | Get inline comments with file:line references; `--awaiting-agent` lists only unresolved threads whose last message is not by an agent, `--awaiting-human` those whose last message is; renders/reports a suggested change if present; tags non-default resolution modes, orphaned threads, and comments made in the web UI's autosquash preview; a review summary appears here too, as an "approved" or "changes requested" comment |
| `claude-reviewer show <id>` | Show detailed PR information, including its branch's push status, its stack and any PR that needs restacking |
| `claude-reviewer comment <id> "text" (-l file:line[-end] [--old] [-c sha] \| --commit-message sha)` | Leave a review comment on a diff line/range or a commit message, marked in the web UI as an AI review |
| `claude-reviewer move <id> <comment-uuid> (-l file:line[-end] [--old] [-c sha] \| --commit-message ref)` | Re-anchor a comment `update` couldn't follow to where its code is now, or a commit-message comment onto the commit it belongs to |
| `claude-reviewer reply <id> <comment-uuid> "text" [-a author]` | Reply to a comment; `-a` defaults to `claude`, or use `-a me`/`-a <name>` |
| `claude-reviewer mirror <id> [--dry-run]` | Copy a GitHub PR's comments (GitHub REST JSON on stdin, e.g. from `gh api --paginate`) into the review as `github:<login>` authors; re-runs add only new ones |
| `claude-reviewer edit <id> <uuid> "text" [--force]` | Rewrite a comment or reply an agent wrote (marked edited in the UI); another author's text takes `--force` |
| `claude-reviewer retract <id> <uuid> [--force]` | Delete a comment (with its thread) or reply an agent wrote; another author's text, or a thread they replied to, takes `--force` |
| `claude-reviewer resolve <id> <comment-uuid> [--reopen]` | Mark a comment thread resolved or unresolved |
| `claude-reviewer since-approval <id> [-f json]` | Show what changed since the PR's latest approval: files with the same changes, and the diff then and now of each file that differs |
| `claude-reviewer approve <id> "message" [-a author]` | Approve a PR as an agent, e.g. to re-apply an approval an update reset; the bundled skills tell Claude to run it only when you ask |
| `claude-reviewer since-reviewed <id> [-c sha] [-f json]` | List the reviewed-file and commit-message marks whose changes differ from the ones they were made on, with the diff (or message) then and now; `-c` limits it to marks on one commit |
| `claude-reviewer mark-reviewed <id> [files...] [-c sha] [-m] [--stale]` | Mark files reviewed on the PR's diff or on one commit (`-c`); `-c` with no files marks the whole commit, `-m` its message; `--stale` re-marks every mark `since-reviewed` lists. The bundled skills tell Claude to run it only when you ask |
| `claude-reviewer authors list\|add\|edit\|remove\|set-default` | Manage reviewer/agent identities used for reply attribution |
| `claude-reviewer update <id> [-t title] [-d description] [-b base] [-h head] [-r repo]` | Update PR diff after making changes and reset status to pending (an approval stays when a rebase or reword leaves the changes the same), listing threads it couldn't re-anchor; optionally retitle, rewrite the description, retarget the base branch, repoint at a new head branch, or move the PR to another checkout (run without `-r` in another clone of the PR's `origin` repository that has its branches, it moves the PR to that clone); warns when PRs stacked on it need restacking |
| `claude-reviewer close <id> [--merged] [--delete-branch [--force]] [-y]` | Close a PR; `--merged` records that its branch was merged elsewhere (e.g. on GitHub). claude-reviewer never merges. PRs stacked on it move to its base branch: with `--merged` they are rebased onto it, otherwise only retargeted. `--delete-branch` then deletes its local branch, unless it has commits the PR doesn't (`--force` overrides) or is checked out; on an already-closed PR it only deletes the branch. Without `-y` it asks for confirmation, and fails when stdin ends without an answer |
| `claude-reviewer restack <id>` | Rebase every PR stacked above `<id>` onto its parent's current branch and re-diff them |
| `claude-reviewer serve [--dev]` | Start the web UI from the clone (pnpm); `--dev` runs the Next.js dev server |
| `claude-reviewer serve --check` | Report whether the web UI is reachable; starts nothing |
| `claude-reviewer stop` | Stop the web UI |
| `claude-reviewer open [id]` | Open the dashboard (or a specific PR) in your browser; reports and suggests `serve` if it's not running yet |
| `claude-reviewer skills install` | Install the bundled Claude Code skills (see below) |
| `claude-reviewer skills list` | List the bundled Claude Code skills |
| `claude-reviewer completion zsh\|bash` | Print a shell completion script (see [Shell Completion](#shell-completion)) |

### Common Options

```bash
# Create with custom base branch
claude-reviewer create -t "Feature" --base develop

# Rename an existing PR, rewrite its description, or retarget it at a
# different base/head branch
claude-reviewer update a1b2c3d4 --title "Feature: OAuth2 login"
claude-reviewer update a1b2c3d4 --description "$(cat /tmp/pr-body.md)"
claude-reviewer update a1b2c3d4 --base develop
claude-reviewer update a1b2c3d4 --head feature-v2

# Get comments as JSON (useful for automation)
claude-reviewer comments a1b2c3d4 --format json

# Filter PR list by status
claude-reviewer list --status pending

# Record a PR as merged on GitHub, without the confirmation prompt
claude-reviewer close a1b2c3d4 --merged --yes

# Abandon a PR
claude-reviewer close a1b2c3d4
```

## Web UI Features

### PR Dashboard
View all PRs with status indicators, filtering, and quick actions.

![PR Dashboard](public/screenshots/dashboard.png)

### Diff Viewer & Reviews
GitHub-style diff viewer with syntax highlighting and inline commenting.

![Diff Viewer](public/screenshots/diff-view.png)

### Autosquash Preview
Review a branch with `fixup!`/`amend!`/`squash!` commits as `git rebase -i --autosquash`
would leave it - each squashed commit with its final message and the commits it folds in.

![Autosquash preview of a squashed commit](public/screenshots/autosquash-preview.png)

Marking a squashed commit reviewed carries over to the commits folded into it, and back:

![Reviewed marks carried from the preview to a fixup commit](public/screenshots/autosquash-cascade.png)

- **PR Dashboard** - View all PRs with status indicators
- **GitHub-style Diff Viewer** - Syntax highlighted, unified diff view
- **Inline Comments** - Click any line number to add a comment
- **Suggested Changes** - Propose exact replacement code inline; "Insert suggestion" seeds the comment box with the current lines to edit down, and can be clicked again to add more than one suggestion to the same comment, or used in a reply to counter an earlier suggestion
- **File Navigation** - Jump between changed files via sidebar
- **Hide Whitespace** - A Files tab switch (the ¶ button), also in the command palette, that shows the
  diff as `git diff -w` makes it, so a re-padded Markdown table or a re-indented block
  shows only the lines whose text changed. A file with only whitespace changes stays in
  the list with a note, and comments on hidden lines are listed above the file's diff.
  Marking a change reviewed with whitespace hidden marks the changes it overlaps in the
  full diff, so a change marked in one view is reviewed in the other too. The setting is
  stored in the browser's localStorage and applies to every PR
- **Generated Files** - A file the repo's `.gitattributes` mark `linguist-generated`, as
  GitHub uses for collapsing them (e.g. `dist/** linguist-generated`), is labelled
  "generated" and starts collapsed, even when it is tracked in git. The attributes are
  read from the commit shown, so the file needs no change in the working tree
- **Autosquash Preview** - On a branch with `fixup!`/`amend!`/`squash!` commits, review it
  as `git rebase -i --autosquash` would leave it. Comments and reviewed marks made there
  follow each squashed commit as more fixups land, and onto the real commit once the
  branch is autosquashed. Reviewed marks also carry across: marking a squashed commit
  covers the commits folded into it, and marking all of those covers the squashed commit
- **Review Actions** - Approve or request changes with optional summary
- **Comment Resolution** - Mark comments as resolved/unresolved. A setting, also in the
  command palette, hides resolved comments in the Files tab; the Conversation tab still
  lists them
- **Resolution Mode** - Tell Claude how to treat a comment: just fix it, discuss it
  first, or fix it only if Claude agrees
- **PR Housekeeping** - Sync, close/reopen, or permanently delete a PR from its page
- **Missing-repo Handling** - A PR whose repository or worktree has since been deleted
  still opens: it shows the last stored diff plus a banner, with the git-backed
  actions (sync, per-commit views) disabled and Delete still available

## Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `DATABASE_DIR` | Directory for SQLite database | `~/.claude-reviewer` |
| `CLAUDE_REVIEWER_HOST` | Host for review URLs | `localhost` |
| `CLAUDE_REVIEWER_WEB_DIR` | Clone whose web app `serve` runs | the clone the CLI runs from |

## Workflow with Claude Code

Claude Reviewer is designed to work seamlessly with Claude Code:

1. **You make a request** to Claude for a code change
2. **Claude creates a branch** and implements the change
3. **Claude creates a PR** using `claude-reviewer create`
4. **You review** in the web UI and add comments
5. **Claude checks comments** with `claude-reviewer comments`
6. **Claude addresses feedback** and runs `claude-reviewer update`
7. **You approve** when satisfied
8. **The branch is pushed and merged on GitHub**, and the PR is closed with
   `claude-reviewer close <id> --merged`

This keeps you in control while leveraging Claude's capabilities.

### Teaching Claude the workflow with Skills

Rather than pasting CLI instructions into every project's `CLAUDE.md`, install the
bundled [Claude Code skills](skills/):

```bash
# Both skills, for every project (~/.claude/skills)
claude-reviewer skills install

# Just the on-demand one, for this project only (<repo>/.claude/skills)
claude-reviewer skills install claude-reviewer --scope project

# See what's bundled
claude-reviewer skills list
```

- **`claude-reviewer`** — the on-demand skill covering create/watch/comments/reply/
  update/close. Use when you explicitly ask for a local review.
- **`claude-reviewer-always`** — a standing habit: Claude proactively asks whether to
  open a local PR before considering non-trivial work "done," before pushing, or
  before opening a GitHub PR. Install this one at the user level so it follows you
  across every repo, not just ones that spell out the workflow in their own
  `CLAUDE.md`.

Restart Claude Code (or start a new session) after installing so it picks up the
new skills.

#### CLAUDE.md integration (manual alternative)

If you'd rather not install the skill — e.g. you're scripting another agent that
doesn't support Claude Code skills — paste the same instructions into the project's
`CLAUDE.md` directly:

```markdown
## Code Review Workflow

When making significant changes, use the local review system:

1. Create a PR for review:
   ```bash
   claude-reviewer create --title "Description of changes"
   ```

2. Wait for review:
   ```bash
   claude-reviewer watch <pr-id> --until changes_requested
   ```

3. Address feedback by replying to comments:
   ```bash
   claude-reviewer comments <pr-id>
   claude-reviewer reply <pr-id> <comment-uuid> "Fixed by doing X"
   ```

4. Update the PR after fixes:
   ```bash
   claude-reviewer update <pr-id>
   ```

5. Once approved, push the branch and merge it on GitHub, then close the PR:
   ```bash
   claude-reviewer close <pr-id> --merged --delete-branch --yes
   ```
```

## Development

### Prerequisites

- Node.js 24+ (with [Corepack](https://nodejs.org/api/corepack.html) enabled — see below)

### Local Development

```bash
# Clone the repository
git clone https://github.com/jdpnielsen/claude-reviewer.git
cd claude-reviewer

# Enable pnpm via Corepack (one-time, per machine) and install dependencies
corepack enable
corepack install
pnpm install

# Run the tests (web app and CLI)
pnpm test

# Start web UI in development mode (http://localhost:41729)
pnpm dev
```

The CLI is TypeScript, run by [tsx](https://tsx.is) without a build step:
`bin/claude-reviewer.mjs` loads `cli/index.ts`, and changes take effect on the
next run.

This repo pins an exact `pnpm` version in `package.json`'s `packageManager` field;
`corepack install` reads that field and downloads the matching `pnpm` release, so
everyone on the team builds with the same package manager version.

### Project Structure

```
claude-reviewer/
├── bin/claude-reviewer.mjs   # CLI entry point
├── cli/                      # CLI commands (Commander)
├── skills/                   # Bundled Claude Code skills
├── app/                      # Next.js app router
│   ├── page.tsx             # PR list dashboard
│   ├── prs/[id]/page.tsx    # PR review page
│   └── api/                 # API routes
├── lib/
│   └── database.ts          # SQLite operations, shared by the CLI and web app
└── package.json
```

## Troubleshooting

### "Not a git repository" error

Run `claude-reviewer` commands from within a git repository.

### `serve` says "No web app found"

`serve` runs the web app in the clone the CLI runs from. Point `serve` at another
clone with:

```bash
export CLAUDE_REVIEWER_WEB_DIR=/path/to/claude-reviewer
```

### Port 41729 already in use

```bash
# Check what's using the port
lsof -i :41729

# Use a different port
claude-reviewer serve --port 41730
```

### Database locked errors

The SQLite database uses WAL mode for concurrent access. If you see lock errors:

```bash
# Check for stale processes
ps aux | grep claude-reviewer

# Reset the database (warning: deletes all data)
rm ~/.claude-reviewer/data.db
```

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

MIT License - see [LICENSE](LICENSE) for details.
