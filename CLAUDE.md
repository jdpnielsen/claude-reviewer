# Claude Code Guidelines

## Code Style

- **Do not put imports inside functions.** All imports should be at the top of the file.
- Follow the project's existing style; `pnpm lint` (oxlint) and `pnpm format` (oxfmt) enforce it.

## Code Review Workflow

When making significant changes, use the local review system:

1. Create a PR for review:
   ```bash
   claude-reviewer create --title "Description of changes"
   ```

2. Wait for review:
   ```bash
   claude-reviewer watch <pr-id>
   ```
   (Default waits for any feedback - approval or changes_requested)

3. Address feedback by replying to comments:
   ```bash
   claude-reviewer comments <pr-id>
   claude-reviewer reply <pr-id> <comment-uuid> "Fixed by doing X"
   ```

4. Update the PR after fixes:
   ```bash
   claude-reviewer update <pr-id>
   ```

5. If approved, push the branch and merge it on GitHub, then close the PR:
   ```bash
   claude-reviewer close <pr-id> --merged --delete-branch --yes
   ```

## Bundled Skills

`skills/` ships two Claude Code skills
(`claude-reviewer`, `claude-reviewer-always`) that document this CLI's commands for
use in *other* projects. They're hand-written, not generated from `cli/`, so they
go stale silently. Whenever you add, rename, remove, or change the behavior of a
`claude-reviewer` CLI command, update the relevant `SKILL.md` file(s) and the CLI
reference table in `README.md` in the same change.

## Development

- Start web UI: `claude-reviewer serve --dev`
- Stop web UI: `claude-reviewer stop`
- Run tests (web app and CLI): `pnpm test`
- Type checking: `pnpm exec tsc --noEmit`
- The CLI (`cli/`, entry point `bin/claude-reviewer.mjs`) runs from source through tsx, so edits take effect on the next run.

## Test Database Isolation

The CLI and the web app can silently write to your **real** `~/.claude-reviewer/data.db` if test isolation is set up wrong. Before any manual/exploratory testing, verify isolation actually worked (e.g. check `~/.claude-reviewer/data.db`'s row counts before/after) rather than assuming an env var took effect.

- `lib/database.ts` resolves `DATABASE_DIR`/`DATABASE_PATH` lazily inside `getDatabase()` (`getDbDir()`/`getDbPath()` functions), not as frozen module-level `const`s. This is required, not stylistic: ES module import hoisting means a test file's own `process.env.DATABASE_PATH = ...` line runs *after* an `import ... from "../lib/database"` statement's side effects, so a frozen top-level const would always resolve to the real path regardless of the env var. Do not revert this to a top-level const.
- The CLI uses the same `lib/database.ts`, so `DATABASE_DIR=<tmp dir> claude-reviewer ...` isolates a manual run. CLI tests go through `__tests__/cli/harness.ts`, which gives each test its own database directory and `HOME`.
