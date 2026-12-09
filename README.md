# Claude Reviewer

[![PyPI version](https://badge.fury.io/py/claude-reviewer.svg)](https://badge.fury.io/py/claude-reviewer)
[![Docker Pulls](https://img.shields.io/docker/pulls/bowles/claude-reviewer)](https://hub.docker.com/r/bowles/claude-reviewer)
[![Python 3.9+](https://img.shields.io/badge/python-3.9+-blue.svg)](https://www.python.org/downloads/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

**Links:** [GitHub Repository](https://github.com/bowlesb/claude-reviewer) | [PyPI Package](https://pypi.org/project/claude-reviewer/) | [Docker Hub Image](https://hub.docker.com/r/bowles/claude-reviewer)

A local PR review system designed for AI-assisted development with Claude Code. Create pull requests, review diffs with inline comments, and manage code reviews—all without leaving your local environment or pushing to GitHub.

## Why Claude Reviewer?

When working with Claude Code on complex changes, you need a way to:

- **Review AI-generated code** before merging into your main branch
- **Leave inline comments** on specific lines for Claude to address
- **Track review status** across multiple iterations
- **Maintain a clean git history** with proper PR workflow

Claude Reviewer bridges the gap between local development and GitHub-style code review.

## Installation

### CLI (Required)

```bash
pip install claude-reviewer
```

### Web UI (Optional)

The web UI runs via Docker (recommended) or locally with Node.js.

#### Option A: Docker (Easiest)
```bash
claude-reviewer serve
```

#### Option B: Local Node.js (No Docker)
Requires Node.js 22.13+ and the source code. This repo pins its `pnpm` version via
[Corepack](https://nodejs.org/api/corepack.html) (bundled with Node.js since 16.9+,
but the pinned `pnpm` release itself requires Node 22.13+ to run):

```bash
# Clone the repo if you haven't already
git clone https://github.com/bowlesb/claude-reviewer.git
cd claude-reviewer

# Enable Corepack and install the pinned pnpm version (one-time, per machine)
corepack enable
corepack install

# Run with local flag
claude-reviewer serve --local
```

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
# Review URL: http://localhost:3000/prs/a1b2c3d4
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
                    │  localhost:3000 │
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
| `claude-reviewer list` | List all PRs, nesting stacked PRs under their parent |
| `claude-reviewer status <id>` | Check PR status (pending/approved/changes_requested) |
| `claude-reviewer comments <id>` | Get inline comments with file:line references; renders/reports a suggested change if present; tags non-default resolution modes, orphaned threads, and comments made in the web UI's autosquash preview; a review summary appears here too, as an "approved" or "changes requested" comment |
| `claude-reviewer show <id>` | Show detailed PR information, including its stack and any PR that needs restacking |
| `claude-reviewer comment <id> "text" (-l file:line[-end] [--old] [-c sha] \| --commit-message sha)` | Leave a review comment on a diff line/range or a commit message, marked in the web UI as an AI review |
| `claude-reviewer move <id> <comment-uuid> -l file:line[-end] [--old] [-c sha]` | Re-anchor a comment `update` couldn't follow to where its code is now |
| `claude-reviewer reply <id> <comment-uuid> "text" [-a author]` | Reply to a comment; `-a` defaults to `claude`, or use `-a me`/`-a <name>` |
| `claude-reviewer mirror <id> [--dry-run]` | Copy a GitHub PR's comments (GitHub REST JSON on stdin, e.g. from `gh api --paginate`) into the review as `github:<login>` authors; re-runs add only new ones |
| `claude-reviewer edit <id> <uuid> "text" [--force]` | Rewrite a comment or reply an agent wrote (marked edited in the UI); another author's text takes `--force` |
| `claude-reviewer retract <id> <uuid> [--force]` | Delete a comment (with its thread) or reply an agent wrote; another author's text, or a thread they replied to, takes `--force` |
| `claude-reviewer resolve <id> <comment-uuid> [--reopen]` | Mark a comment thread resolved or unresolved |
| `claude-reviewer authors list\|add\|edit\|remove\|set-default` | Manage reviewer/agent identities used for reply attribution |
| `claude-reviewer update <id> [-t title] [-d description] [-b base] [-h head] [-r repo]` | Update PR diff after making changes, listing threads it couldn't re-anchor; optionally retitle, rewrite the description, retarget the base branch, repoint at a new head branch, or move the PR to another checkout; warns when PRs stacked on it need restacking |
| `claude-reviewer close <id> [--merged] [--delete-branch [--force]] [-y]` | Close a PR; `--merged` records that its branch was merged elsewhere (e.g. on GitHub). claude-reviewer never merges. PRs stacked on it move to its base branch: with `--merged` they are rebased onto it, otherwise only retargeted. `--delete-branch` then deletes its local branch, unless it has commits the PR doesn't (`--force` overrides) or is checked out; on an already-closed PR it only deletes the branch |
| `claude-reviewer restack <id>` | Rebase every PR stacked above `<id>` onto its parent's current branch and re-diff them |
| `claude-reviewer serve` | Start the web UI (Docker) |
| `claude-reviewer serve --local` | Start the web UI locally (pnpm) |
| `claude-reviewer serve --check` | Report whether the web UI is reachable; starts nothing |
| `claude-reviewer stop` | Stop the web UI |
| `claude-reviewer open [id]` | Open the dashboard (or a specific PR) in your browser; reports and suggests `serve` if it's not running yet |
| `claude-reviewer skills install` | Install the bundled Claude Code skills (see below) |
| `claude-reviewer skills list` | List the bundled Claude Code skills |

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
- **Autosquash Preview** - On a branch with `fixup!`/`amend!`/`squash!` commits, review it
  as `git rebase -i --autosquash` would leave it. Comments and reviewed marks made there
  follow each squashed commit as more fixups land, and onto the real commit once the
  branch is autosquashed. Reviewed marks also carry across: marking a squashed commit
  covers the commits folded into it, and marking all of those covers the squashed commit
- **Review Actions** - Approve or request changes with optional summary
- **Comment Resolution** - Mark comments as resolved/unresolved
- **Resolution Mode** - Tell Claude how to treat a comment: just fix it, discuss it
  first, or fix it only if Claude agrees
- **PR Housekeeping** - Sync, close/reopen, or permanently delete a PR from its page
- **Missing-repo Handling** - A PR whose repository or worktree has since been deleted
  still opens: it shows the last stored diff plus a banner, with the git-backed
  actions (sync, per-commit views, AI review) disabled and Delete still available

## Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `DATABASE_DIR` | Directory for SQLite database | `~/.claude-reviewer` |
| `CLAUDE_REVIEWER_HOST` | Host for review URLs | `localhost` |
| `CLAUDE_REVIEWER_WEB_DIR` | Path to web UI directory | (auto-detected) |

### Docker Volumes

The web UI mounts these volumes:

```yaml
volumes:
  - ~/.claude-reviewer:/data:rw     # Database
  - ~/:/host-home:rw                # Repository access
```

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
bundled [Claude Code skills](claude-reviewer-cli/claude_reviewer/skills/):

```bash
claude-reviewer skills install   # installs both, at ~/.claude/skills
```

- **`claude-reviewer`** — the on-demand skill covering create/watch/comments/reply/
  update/close. Use when you explicitly ask for a local review.
- **`claude-reviewer-always`** — a standing habit: Claude proactively asks whether to
  open a local PR before considering non-trivial work "done," before pushing, or
  before opening a GitHub PR. Install this one at the user level so it follows you
  across every repo, not just ones that spell out the workflow in their own
  `CLAUDE.md`.

See [claude-reviewer-cli/README.md](claude-reviewer-cli/README.md#claude-code-skills)
for details, including the manual `CLAUDE.md`-snippet alternative for agents that
don't support Claude Code skills.

## Development

### Prerequisites

- Python 3.9+
- Node.js 22.13+ (with [Corepack](https://nodejs.org/api/corepack.html) enabled — see below;
  required by the pinned `pnpm` version)
- Docker (for web UI)

### Local Development

```bash
# Clone the repository
git clone https://github.com/bowlesb/claude-reviewer.git
cd claude-reviewer

# Install CLI in development mode
cd claude-reviewer-cli
pip install -e ".[dev]"

# Run CLI tests
make test

# Enable pnpm via Corepack (one-time, per machine) and install web dependencies
cd ..
corepack enable
corepack install
pnpm install

# Start web UI in development mode
pnpm dev
```

This repo pins an exact `pnpm` version in `package.json`'s `packageManager` field;
`corepack install` reads that field and downloads the matching `pnpm` release, so
everyone on the team builds with the same package manager version.

### Project Structure

```
claude-reviewer/
├── claude-reviewer-cli/      # Python CLI package
│   ├── claude_reviewer/
│   │   ├── cli.py           # CLI commands (Click)
│   │   ├── database.py      # SQLite operations
│   │   ├── git_ops.py       # Git operations (GitPython)
│   │   ├── models.py        # Data models
│   │   └── skills/          # Bundled Claude Code skills
│   └── pyproject.toml
├── app/                      # Next.js app router
│   ├── page.tsx             # PR list dashboard
│   ├── prs/[id]/page.tsx    # PR review page
│   └── api/                 # API routes
├── lib/
│   └── database.ts          # TypeScript DB layer
├── Dockerfile
└── docker-compose.yml
```

## Troubleshooting

### "Not a git repository" error

Run `claude-reviewer` commands from within a git repository.

### Web UI shows "docker-compose.yml not found"

```bash
# Option 1: Run from the claude-reviewer directory
cd /path/to/claude-reviewer
claude-reviewer serve

# Option 2: Specify the path
claude-reviewer serve --dir /path/to/claude-reviewer

# Option 3: Set environment variable
export CLAUDE_REVIEWER_WEB_DIR=/path/to/claude-reviewer
```

### Port 3000 already in use

```bash
# Check what's using the port
lsof -i :3000

# Use a different port
claude-reviewer serve --port 3001
```

### Database locked errors

The SQLite database uses WAL mode for concurrent access. If you see lock errors:

```bash
# Check for stale processes
ps aux | grep claude-reviewer

# Reset the database (warning: deletes all data)
rm ~/.claude-reviewer/data.db
```

### Docker "authorization failed" or "repository does not exist"

If you see these errors when running `serve`:
1.  Ensure you have Docker installed and running.
2.  The image `bowlesb/claude-reviewer` is public, but if you have issues, try logging out:
    ```bash
    docker logout
    ```
3.  If you are trying to push/build custom images, ensure you are logged in:
    ```bash
    docker login
    ```

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

MIT License - see [LICENSE](LICENSE) for details.
