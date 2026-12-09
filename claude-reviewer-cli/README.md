# Claude Reviewer

A local PR review system for Claude Code. Create pull requests, review diffs with inline comments, and approve changes before they reach GitHub, all without leaving your terminal.

[![PyPI version](https://badge.fury.io/py/claude-reviewer.svg)](https://badge.fury.io/py/claude-reviewer)
[![Python 3.9+](https://img.shields.io/badge/python-3.9+-blue.svg)](https://www.python.org/downloads/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Why Claude Reviewer?

When working with AI coding assistants like Claude, you often want to review changes before merging them. Claude Reviewer provides:

- **GitHub-like code review** - View diffs, add inline comments, approve or request changes
- **CLI-first workflow** - Perfect for AI agents that work in the terminal
- **Local & private** - All data stays on your machine
- **No external dependencies** - Just SQLite for storage

## Installation

```bash
pip install claude-reviewer

# Teach Claude the review workflow (installs to ~/.claude/skills)
claude-reviewer skills install
```

See [Claude Code Skills](#claude-code-skills) below for what gets installed and the
project-scoped alternative.

## Quick Start

### 1. Create a PR

```bash
# On your feature branch with changes
claude-reviewer create --title "Add new feature"

# Output:
# PR #a1b2c3d4 created successfully
# Review URL: http://localhost:3456/prs/a1b2c3d4
```

### 2. Start the Web UI

```bash
# Start the review interface
claude-reviewer serve
```

### 3. Review, Then Close

```bash
# Check status
claude-reviewer status a1b2c3d4
# Output: changes_requested

# See comments
claude-reviewer comments a1b2c3d4
# Output: [src/app.py:42] Please add error handling here

# After addressing feedback, update the PR
claude-reviewer update a1b2c3d4

# Once approved, push the branch and merge it on GitHub, then record that here
claude-reviewer close a1b2c3d4 --merged --delete-branch
```

## Commands

| Command | Description |
|---------|-------------|
| `create` | Create a new PR from current branch; stacks it on an open PR when the branch was cut from that PR's branch |
| `list` | List all PRs, nesting stacked PRs under their parent |
| `status` | Check PR status |
| `comments` | Get inline comments with file:line references; renders/reports a suggested change if present; tags non-default resolution modes, orphaned threads, and comments made in the web UI's autosquash preview; a review summary appears here too, as an "approved" or "changes requested" comment |
| `show` | Show detailed PR information, including its stack and any PR that needs restacking |
| `comment <id> "text" (-l file:line[-end] [--old] [-c sha] \| --commit-message sha)` | Leave a review comment on a diff line/range or a commit message, marked in the web UI as an AI review |
| `move <id> <comment-uuid> -l file:line[-end] [--old] [-c sha]` | Re-anchor a comment `update` couldn't follow to where its code is now |
| `reply <id> <comment-uuid> "text" [-a author]` | Reply to a comment (defaults to `claude`; use `-a me` for the configured human reviewer) |
| `mirror <id> [file\|-] [--dry-run]` | Copy a GitHub PR's comments (GitHub REST JSON on stdin) into the review, as `github:<login>` authors; re-runs add only new ones |
| `edit <id> <uuid> "text" [--force]` | Rewrite a comment or reply an agent wrote (marked edited); another author's text takes `--force` |
| `retract <id> <uuid> [--force]` | Delete a comment (with its thread) or reply an agent wrote; another author's text, or a thread they replied to, takes `--force` |
| `resolve <id> <comment-uuid> [--reopen]` | Mark a comment thread resolved or unresolved |
| `authors list\|add\|edit\|remove\|set-default` | Manage reviewer/agent identities |
| `update [-t title] [-d description] [-b base] [-h head] [-r repo]` | Update PR diff after making changes, listing threads it couldn't re-anchor; optionally retitle, rewrite the description, retarget the base branch, repoint at a new head branch, or move the PR to another checkout; warns when PRs stacked on it need restacking |
| `close <id> [--merged] [--delete-branch [--force]] [-y]` | Close a PR; `--merged` records that its branch was merged elsewhere (e.g. on GitHub). claude-reviewer never merges. PRs stacked on it move to its base branch: with `--merged` they are rebased onto it, otherwise only retargeted. `--delete-branch` then deletes its local branch, unless it has commits the PR doesn't (`--force` overrides) or is checked out; on an already-closed PR it only deletes the branch |
| `restack <id>` | Rebase every PR stacked above `<id>` onto its parent's current branch and re-diff them |
| `serve` | Start the web UI |
| `serve --check` | Report whether the web UI is reachable; starts nothing |
| `stop` | Stop the web UI |
| `open [id]` | Open the dashboard (or a specific PR) in your browser; reports and suggests `serve` if it's not running yet |
| `skills install` / `skills list` | Install/list the bundled Claude Code skills (see below) |

## CLI Reference

### Create a PR

```bash
claude-reviewer create \
  --title "Feature: Add user authentication" \
  --description "Implements OAuth2 login flow" \
  --base main \
  --head feature/auth
```

### List PRs

```bash
# All PRs
claude-reviewer list

# Filter by status
claude-reviewer list --status pending
claude-reviewer list --status approved
claude-reviewer list --status changes_requested
```

### Get Comments

```bash
# Human-readable format
claude-reviewer comments a1b2c3d4

# JSON format (for automation)
claude-reviewer comments a1b2c3d4 -f json

# Only unresolved comments
claude-reviewer comments a1b2c3d4 --unresolved
```

Each comment carries a resolution mode set by the reviewer in the web UI: `fix` (the
default - no tag shown), `discuss` (tagged `[discuss]` - don't change code yet, reply
first), or `fix_if_agreed` (tagged `[fix-if-agreed]` - implement it if you agree,
otherwise reply with why not). The JSON format includes it as `resolution_mode` on
every comment, plus `author`/`author_kind` (`"agent"` for a comment Claude wrote,
tagged `[by claude]` in the text format).

### Leave a Comment

```bash
# On a line or range of the PR's diff (new side)
claude-reviewer comment a1b2c3d4 "Kept this sync on purpose" -l src/client.py:40-52

# On the deleted side, as a question
claude-reviewer comment a1b2c3d4 "Was this intentional?" -l src/client.py:12 --old --mode discuss

# On one commit's own diff, or on its message
claude-reviewer comment a1b2c3d4 "Split this out?" -l src/client.py:40 -c 3f2a1bc
claude-reviewer comment a1b2c3d4 "Say why, not what" --commit-message 3f2a1bc
```

The web UI marks these as an AI review. The file must be changed in the diff being
commented on, and the lines must exist on the chosen side. The comment's anchor is
captured the same way the web UI's is, so `update` relocates it across a rebase.
`--mode` takes `fix` (default), `discuss` or `fix-if-agreed`, and `-a` defaults to
`claude` (`-a me` or `-a <name>` for another registered author).

### Update a PR

`update` re-diffs `base_ref..head_ref` and resets the PR to `pending`. It can also
edit the PR's title, description, base branch, head branch and repository in the
same call:

```bash
# Just pick up new commits
claude-reviewer update a1b2c3d4

# Rename the PR
claude-reviewer update a1b2c3d4 --title "Feature: OAuth2 login"

# Rewrite the description (markdown, rendered in the web UI)
claude-reviewer update a1b2c3d4 --description "$(cat /tmp/pr-body.md)"

# Retarget at a different base branch (re-diffs against it)
claude-reviewer update a1b2c3d4 --base develop

# Repoint at a different head branch (re-diffs from it)
claude-reviewer update a1b2c3d4 --head feature-v2

# Move the PR to another checkout, e.g. after its worktree was removed
claude-reviewer update a1b2c3d4 --repo ~/code/my-project
```

`--description` replaces the body outright; omit it to keep the current one, or
pass `--description ""` to clear it. The web UI renders it as markdown, so
headings, lists and fenced code blocks all come through.

Both `--base` and `--head` are validated before anything is written, and the two
can't name the same branch. `--repo` is saved as the PR's repository, so the web UI
and later commands use it too; since a different checkout may not have the PR's
branches, both are checked there even when they aren't changing. Changing either re-runs comment relocation, so the
review thread follows the new diff where the old anchors can still be matched;
comments whose lines no longer exist are marked as such rather than dropped.

Any open thread an `update` couldn't re-anchor is listed after it runs, and
`comments` tags it `[orphaned]`. Once you've found where its code went, move it
there (validated like `comment -l`, and re-anchored for later updates):

```bash
claude-reviewer move a1b2c3d4 <comment-uuid> -l src/client.py:88
```

Every `update` also carries the web UI's "reviewed" marks - on files and on
commit messages alike - across a rebase or amend. Marks are stored against a
commit SHA, so a rewritten history would otherwise reset all of them; `update`
re-points each one at the commit its SHA became. The mark itself still holds a
content hash from when it was made, so anything the rewrite genuinely changed
(a file's contents, a reworded message) goes back to unreviewed while
everything it only re-SHA'd stays marked.

### Close

claude-reviewer never merges a branch. Merge it on GitHub (or wherever the
project merges), then close the PR here:

```bash
# Record that the branch was merged elsewhere
claude-reviewer close a1b2c3d4 --merged

# Abandon a PR
claude-reviewer close a1b2c3d4

# Skip the confirmation prompt
claude-reviewer close a1b2c3d4 --merged --yes

# Also delete the local branch (`git branch -D`, so squash merges work)
claude-reviewer close a1b2c3d4 --merged --delete-branch

# Delete the branch of a PR that's already closed
claude-reviewer close a1b2c3d4 --delete-branch
```

`--delete-branch` runs after the stacked PRs have moved. It keeps the branch,
printing why, when the branch has commits past the PR's last `update` (pass
`--force` to delete it anyway) or is checked out in a worktree (it prints the
`git worktree remove` command). The PR is closed either way. Remote branches
are left alone; GitHub can delete those on merge. The web UI's Close menu has a
**Delete branch** checkbox that does the same, without `--force`.

### Stacked PRs

A PR whose base branch is another open PR's head branch is *stacked* on it. `create`
sets this up for you: with no `--base`, if the current branch was cut from an open
PR's branch it targets that branch (the nearest one, for a chain) instead of the
default branch. Pass `--base main` to opt out.

```bash
git checkout -b feat/schema main && git commit ...
claude-reviewer create -t "Schema"     # base: main
git checkout -b feat/api && git commit ...
claude-reviewer create -t "API"        # base: feat/schema
```

`list` nests stacked PRs under their parent and `show` prints the whole stack.

**Restacking.** After amending or rebasing a PR that others are stacked on, the PRs
above it still sit on its old commits - `update` and `show` flag them. `restack`
rebases each of them onto its parent's new tip, top-down, cutting at the parent tip
it was originally built on so only its own commits are replayed, then re-diffs it
and relocates its comments:

```bash
claude-reviewer update <schema-pr>     # after amending feat/schema
claude-reviewer restack <schema-pr>    # rebases feat/api (and anything above it)
```

It needs a clean working tree, puts you back on the branch you started on, and on
a conflict aborts that rebase, leaving the branch untouched, and stops. A restacked
PR keeps its review status when its diff comes out unchanged.

**Closing.** Closing a PR moves the PRs stacked directly on it to its base
branch. `close --merged` rebases each of them onto that branch, cutting at the
closed PR's tip so only their own commits are replayed (a squash merge on GitHub
works too), re-diffs them and restacks the PRs above them. A PR whose diff comes
out unchanged keeps its review status. Like `restack`, it needs a clean working
tree and puts you back where you started; on a conflict it aborts that rebase,
leaves the closed PR open and prints the commands to finish by hand. `close`
without `--merged` only retargets them, so they keep the closed PR's commits.

### Mirror a GitHub PR's comments

```bash
# Copy review comments, reviews and conversation comments from GitHub PR #N.
# Re-run the same command to pick up new ones; --dry-run previews.
{ gh api --paginate repos/OWNER/REPO/pulls/N/comments; gh api --paginate repos/OWNER/REPO/pulls/N/reviews; gh api --paginate repos/OWNER/REPO/issues/N/comments; } | claude-reviewer mirror <id>
```

Each GitHub user is registered as the author `github:<login>` (kind `agent` for
bots), and each mirrored comment keeps a link to the original. Inline comments
that are outdated or off the local diff come in orphaned. Nothing is written
back to GitHub.

### Manage Authors

```bash
# List registered authors (shows which is default for each kind)
claude-reviewer authors list

# Register a new reviewer identity
claude-reviewer authors add "Jane Doe" --kind human --email jane@example.com

# Rename an existing author (past replies referencing it update automatically)
claude-reviewer authors edit "Jane Doe" --name "Jane R. Doe"

# Make an author the default for its kind (used by --author me / --author claude)
claude-reviewer authors set-default "Jane R. Doe"

# Remove an author (refuses if referenced by any reply, or if it's a current default)
claude-reviewer authors remove "Jane R. Doe"
```

## Web UI

The web interface provides:

### PR Review
- **Diff viewer** - Syntax-highlighted diffs with expandable context
- **Inline comments** - Click any line number to add a comment with threaded replies
- **Suggested changes** - Propose exact replacement code inline; "Insert suggestion" seeds the comment box with the current lines to edit down, and can be clicked again to add more than one suggestion to the same comment, or used in a reply to counter an earlier suggestion
- **File tree** - Navigate between changed files (organized by folder)
- **Review actions** - Approve or request changes
- **AI Review** - Request automated code review with full codebase context
- **Markdown preview** - Toggle between raw diff and rendered markdown
- **Comment management** - Edit, resolve/unresolve, and reply to comments
- **Resolution mode** - Mark a comment "just fix it", "let's discuss", or "fix if you
  agree" - shown as a tag in `comments` output so Claude doesn't treat every comment
  as a mandate to change code

### Browse Mode
- **Repository browser** - Browse any local repository
- **Code conversations** - Click any line to start a conversation with Claude
- **Auto-responses** - Claude automatically responds to your comments
- **Line tracking** - Conversations track their original line even as code changes

Start it with:

```bash
claude-reviewer serve
```

This automatically pulls the Docker image from Docker Hub and starts the web UI.
Open http://localhost:3456 to view your PRs.

### Serve Options

```bash
# Use a different port
claude-reviewer serve --port 8080

# Skip pulling latest image (use cached)
claude-reviewer serve --no-pull

# Development mode (uses local docker-compose)
claude-reviewer serve --dev
```

## Configuration

### Default Port

The web UI runs on port **3456** by default (chosen to avoid conflicts with common dev servers like React on 3000).

To use a different port:

```bash
# Via environment variable
PORT=8080 claude-reviewer serve

# Or via CLI flag
claude-reviewer serve --port 8080
```

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Port for web UI | `3456` |
| `CLAUDE_REVIEWER_HOST` | Host for review URLs | `localhost` |
| `CLAUDE_REVIEWER_WEB_DIR` | Path to web app | (auto-detected) |

### Database Location

Data is stored in `~/.claude-reviewer/data.db`

### Claude Code Skills

The CLI ships two [Claude Code skills](https://docs.claude.com/en/docs/claude-code/skills)
that teach Claude the review workflow directly, so you don't have to paste CLI
instructions into every project's `CLAUDE.md` by hand:

| Skill | What it does |
|---|---|
| `claude-reviewer` | The review-cycle mechanics: create/watch/comments/reply/update/close. Triggers when you (or Claude) explicitly invoke the review flow. |
| `claude-reviewer-always` | A standing habit: before Claude calls a non-trivial change "done," pushes, or opens a GitHub PR, it asks whether to open a local claude-reviewer PR first. |

Install them with:

```bash
# Both skills, for every project (~/.claude/skills)
claude-reviewer skills install

# Just the on-demand one, for this project only (<repo>/.claude/skills)
claude-reviewer skills install claude-reviewer --scope project

# See what's bundled with this install
claude-reviewer skills list
```

Installing `claude-reviewer-always` at the user scope is what makes the workflow
"just happen" across every repo you work in, without editing each project's
`CLAUDE.md`. Restart Claude Code (or start a new session) after installing so it
picks up the new skill.

### CLAUDE.md Integration (manual alternative)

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
   claude-reviewer close <pr-id> --merged --delete-branch
   ```
```

## Docker

The `claude-reviewer serve` command automatically pulls and runs the Docker image.
You don't need to manually manage Docker - just run:

```bash
claude-reviewer serve   # Pulls image and starts container
claude-reviewer stop    # Stops the container
```

### Manual Docker Usage

If you prefer to run Docker manually:

```bash
# Pull and run (using host user for proper file permissions)
docker run -d \
  --name claude-reviewer-web \
  --user "$(id -u):$(id -g)" \
  -p 3456:3000 \
  -v ~/.claude-reviewer:/data \
  -v ~:/host-home:ro \
  bowles/claude-reviewer:latest
```

### Development with Docker Compose

For local development:

```bash
git clone https://github.com/bowlesb/claude-reviewer
cd claude-reviewer
pip install -e claude-reviewer-cli
claude-reviewer serve --dev
```

## Integration with Claude Code

Claude Reviewer is designed to work seamlessly with Claude Code:

```bash
# Claude makes changes
git checkout -b feature/new-thing
# ... Claude writes code ...
git commit -m "Add new feature"

# Claude creates PR
claude-reviewer create --title "Add new feature"
# Output: Review URL: http://localhost:3456/prs/abc123

# User reviews in browser, requests changes

# Claude checks for feedback
claude-reviewer status abc123  # "changes_requested"
claude-reviewer comments abc123
# [src/api.py:45] Add input validation

# Claude addresses feedback
# ... makes fixes ...
git commit -m "Add input validation"
claude-reviewer update abc123

# User approves

# The branch is pushed and merged on GitHub, then the PR is closed
claude-reviewer close abc123 --merged
```

## Development

```bash
# Clone the repo
git clone https://github.com/benbowles/claude-reviewer
cd claude-reviewer/claude-reviewer-cli

# Install with dev dependencies
pip install -e ".[dev]"

# Run tests
make test

# Type checking
make typecheck

# Format code
make format
```

## License

MIT
