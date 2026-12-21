---
name: claude-reviewer
description: Run a local, offline PR review cycle with the claude-reviewer CLI instead of pushing straight to a GitHub PR. Use this whenever the user asks to "open/create a claude-reviewer PR," "get this reviewed locally," "check the review status/comments," "address the review feedback," "update the PR," or "close the PR" — or whenever you've just finished a feature branch and need a human review checkpoint before it goes further. Covers create/watch/comments/comment/reply/edit/update/close plus the web UI (serve/stop) and multi-agent usage. Requires the `claude-reviewer` CLI (run from a clone of its repo) and a git repo on a feature branch (not main).
---

# claude-reviewer: local PR review cycle

`claude-reviewer` is GitHub-style PR review that never leaves the machine: a local
SQLite-backed web UI at `localhost:41729` where a human leaves inline comments on a
diff, and you (Claude) read and address them from the terminal. Nothing is pushed
anywhere until the human approves, and claude-reviewer itself never merges.

The point isn't ceremony — it's a checkpoint between "AI generated this" and "this is
now in the codebase." Treat your own diff the way you'd want a junior engineer's diff
treated: it needs a second pair of eyes before it's trusted, not because the code is
presumed bad, but because nobody has looked yet.

**Skip this for**: one-off scripts, throwaway exploration, or anything you're about to
discard anyway. There's no point staging a review for code nobody will read again.

**Use this for**: anything headed for production, anything more than one person will
touch, anything that will outlive this conversation.

## Before you start

1. Confirm you're on a feature branch, not `main`/`master` — a PR can't have the same
   head and base branch.
2. Confirm there's something to review: `git status` should show committed changes
   that differ from the base branch. Uncommitted changes don't show up in the diff.
3. Check whether the web UI is reachable with `claude-reviewer serve --check` (no
   side effects — it only reports, exit 0 means running, exit 1 means not). Whether
   to actually *start* it is the human's call, not yours: never run plain
   `claude-reviewer serve` on their behalf. If the check comes back not-running, ask
   them to run it before you hand over a URL.

## Open (or update) early: don't wait on slow checks

The human's review is the slowest step in the loop, so start it as soon as the diff is
worth reading. Once the **fast checks** pass — lint, typecheck, formatting, and unit
tests (the ones that finish in seconds to a minute or two) — commit and `create` the PR
(or `update` an existing one) straight away. Then run the slow ones: e2e/browser tests,
integration suites, full builds, visual runs, anything that takes minutes.

- Don't end a turn with "I'll open the claude-reviewer PR once the checks pass." Open
  it now and say which slow checks are still running.
- If a slow check then fails, fix it, commit, and `update` the PR again, mentioning the
  fix in a `reply` or the description if the reviewer may have read the old version.
  An extra `update` is cheap; a reviewer left idle while e2e runs is not.
- Do hold back when a fast check fails, or the change doesn't build — that diff isn't
  ready to read yet.
- Same for every later round: after addressing feedback, run the fast checks, `update`,
  then re-run the slow ones.

## The review loop

```bash
# 1. Make the change on a feature branch, run the fast checks, commit it
git checkout -b feature/my-change
# ...edit... then lint / typecheck / unit tests
git add -A && git commit -m "Add the thing"

# 2. Open a PR for review now - run e2e/slow suites afterwards, `update` if they fail
claude-reviewer create --title "Add the thing" --base main
# -> PR #a1b2c3d4 created. Review URL: http://localhost:41729/prs/a1b2c3d4

# 2b. Before handing that URL over, confirm it'll actually load
claude-reviewer serve --check || echo "ask the human to run: claude-reviewer serve"

# 3. Block until the human responds (approval or changes requested)
claude-reviewer watch a1b2c3d4
# prints the requested comments automatically if changes were requested

# 4. Read every comment, including ones `watch` already printed
claude-reviewer comments a1b2c3d4 --unresolved
# a comment may include a suggested change - see below
# on later rounds, --awaiting-agent skips the threads where your reply is
# the last message and the reviewer hasn't answered yet

# 5. Make the fixes, run the fast checks, commit them
git add -A && git commit -m "Address review feedback"

# 6. Tell the reviewer what you changed, per comment
claude-reviewer reply a1b2c3d4 <comment-uuid> "Fixed by validating the token before use"

# 6b. Got a reply wrong (wrong SHA, stale claim)? Fix it in place, using the
#     reply ID `comments` prints next to its author; the UI marks it edited
claude-reviewer edit a1b2c3d4 <reply-uuid> "Fixed in 1f9cde2 by validating the token before use"

# 7. Push the new diff into the same PR (this resets status to pending,
#    unless it was approved and only a rebase or reword changed it)
claude-reviewer update a1b2c3d4

# 8. Loop back to step 3 until status is "approved"
claude-reviewer status a1b2c3d4

# 9. Once approved, push the branch and the human merges it on GitHub.
#    After it has landed, record that here:
claude-reviewer close a1b2c3d4 --merged --delete-branch --yes
```

Reply to *every* unresolved comment before calling `update`, even ones you disagree
with — say why instead of silently ignoring them. A reviewer who gets ignored stops
leaving comments.

### Threads `update` couldn't re-anchor

`update` follows each comment to wherever its line went, but when the code under it
changed too much (rewritten, moved to another file, deleted), it can't. It then lists
those open threads after the "PR Updated" panel, and `comments` tags them
`[orphaned]` (`"status": "orphaned"` with `-f json`). Left alone they sit on a stale
line, so deal with each one before handing the PR back:

- **The code moved or was rewritten**: find where it lives now and
  `claude-reviewer move <id> <comment-uuid> -l file:line[-end]` (plus `--old` / `-c sha`
  if it belongs on the deleted side or one commit's diff). The thread keeps its
  replies and gets a fresh anchor for later updates.
- **The commit it was on was rewritten**: a comment on a commit's message follows
  its commit by patch, by message, or by a subject no other commit has. When a
  rebase changed all three, `claude-reviewer move <id> <comment-uuid>
  --commit-message <ref>` moves it onto the commit it belongs to now.
- **The code is gone**: `reply` saying what happened to it (e.g. "deleted - this
  path is handled by X now") so the reviewer isn't left guessing.

### Comments on the autosquash preview

On a branch with `fixup!`/`amend!`/`squash!` commits, the reviewer can review it in the
web UI as `git rebase -i --autosquash` would leave it. A comment made there names a
commit that exists only in that preview: `comments` tags it
`[<sha>, autosquash preview]` (`"in_autosquash_preview": true` with `-f json`), and
`git show <sha>` shows it - the PR commit of the same subject with its fixups folded
in. Address it on that PR commit, with another fixup or by editing it, and `reply` as
usual. The web UI moves the comment along as the branch changes, onto the real commit
once the branch is autosquashed.

### Suggested changes

A reviewer can propose exact replacement code for the lines a comment is anchored to,
GitHub-style, instead of just describing the fix in prose — and a single comment can
contain more than one suggestion fence. `comments` renders each as a labeled,
syntax-highlighted block instead of raw fenced markdown; with `-f json` they're also
broken out as a `suggestions` field (a list of proposed-line-lists, empty if the
comment has none) so you don't have to re-parse the text yourself. A reply can carry
one too — typically the reviewer's revised take on an earlier suggestion — rendered
the same way and given its own `suggestions` field in the JSON; when a thread has
several, read the replies to see which one the reviewer settled on. Treat it like any
other feedback: apply the suggested code with your own edit tools, then `reply`
explaining what you did (or why you did something different) before `update`. There's
no separate "apply" command — the CLI only surfaces suggestions, it doesn't touch
files.

### Resolution mode: not every comment means "fix it"

Each comment carries a resolution mode the reviewer picked when they wrote it, shown
as a tag in `comments` output (omitted for the default, so most comments show no
tag at all) and as a `resolution_mode` field with `-f json`:

- **no tag / `fix`** — implement it, the default and by far the most common case.
- **`[discuss]`** — don't touch the code yet. `reply` with your view, a question, or
  a counter-proposal, and leave the thread unresolved until the reviewer responds.
- **`[fix-if-agreed]`** — implement it if you agree; if you don't, `reply` explaining
  why not and leave it unresolved rather than either silently skipping it or making a
  change you disagree with.

Only `fix` should ever be treated as an unconditional mandate. Getting a `discuss` or
`fix-if-agreed` comment right is worth more than getting to `update` faster.

### Leaving your own review comments

`comment` writes a review comment the web UI marks as an AI review, so it's never
mistaken for the reviewer's own. Use it to point the reviewer at something specific -
a trade-off you made, a spot you're unsure about - or, if you're the one reviewing
someone else's PR, for the review itself:

```bash
claude-reviewer comment a1b2c3d4 "Kept the retry loop sync; async needs a wider change" -l src/client.py:40-52
claude-reviewer comment a1b2c3d4 "Was this intentional?" -l src/client.py:12 --old --mode discuss
claude-reviewer comment a1b2c3d4 "Say why, not what" --commit-message 3f2a1bc
```

`-l` takes `file:line` or `file:start-end` on the diff's new side (`--old` for the
deleted side); add `-c <sha>` to comment on one commit's diff instead of the whole
PR's. The file must be changed in that diff and the lines must exist. In `comments`
output your comments are tagged `[by claude]` (`author_kind: "agent"` in JSON). Don't
"address" one of those yourself: until someone replies, it's waiting on the reviewer.

### If asked to iterate without blocking

`watch` parks the terminal until something changes, which is right when a human is
actively reviewing right now. If you were told to keep working and come back later,
poll instead:

```bash
claude-reviewer status a1b2c3d4                    # pending | approved | changes_requested
claude-reviewer comments a1b2c3d4 -f json           # machine-readable, for scripting
```

## Command reference

| Command | What it does |
|---|---|
| `create -t "Title" [-d description] [-b base] [-h head]` | Open a PR from the current diff. Base/head auto-detect if omitted: when the head branch was cut from another open PR's branch, the new PR stacks on it (see Stacked PRs below), otherwise it targets the default branch. `-d` takes markdown, which the web UI renders. |
| `list [-s status] [--all]` | List PRs (current repo only unless `--all`), with stacked PRs nested under their parent. The Remote column compares each open PR's branch with its remote-tracking branch as of the last fetch or push: `not pushed`, `in sync`, `N ahead`, `N behind`, `N ahead, M behind` (diverged, as after a rebase not yet force-pushed), `remote deleted` or `unknown`. |
| `status <id>` | `pending` / `approved` / `changes_requested` / `merged` / `closed`. |
| `show <id>` | Full PR detail + diff preview, including the branch's push status (Remote), plus the PR's stack if it's in one - flagging any PR that `needs restack` and showing each PR's push status. |
| `comments <id> [--unresolved \| --awaiting-agent \| --awaiting-human] [-f json]` | `--awaiting-agent`/`--awaiting-human` list only unresolved threads whose last message (the comment, or its last reply) is not / is by an agent. Inline comments as `file:line` + text; renders/reports a suggested change if present; tags non-default resolution modes (`[discuss]`/`[fix-if-agreed]`) agent-written comments (`[by claude]`), ones `update` couldn't re-anchor (`[orphaned]`), and ones made in the web UI's autosquash preview (`[sha, autosquash preview]`). A review's summary appears here too, tagged "changes requested" or "approved" - `reply` to it like any other comment. |
| `comment <id> "text" (-l file:line[-end] [--old] [-c sha] \| --commit-message sha) [--mode m] [-a author]` | Leave a review comment on a diff line/range or a commit message, marked in the web UI as an AI review. Anchored like a web UI comment, so `update` relocates it. `--mode` is `fix` (default), `discuss` or `fix-if-agreed`; `-a` defaults to `claude`. |
| `move <id> <comment-uuid> (-l file:line[-end] [--old] [-c sha] \| --commit-message ref)` | Re-anchor a comment `update` reported it couldn't follow: a line comment with `-l` (validated like `comment`'s `-l`) where its code is now, a commit-message comment with `--commit-message` onto a commit of the PR. |
| `reply <id> <comment-uuid> "text" [-a author]` | Explain what you did about a comment. `-a` defaults to `claude`; use `-a me` to reply as the configured human reviewer instead, or `-a <name>` for any other registered author. |
| `mirror <id> [file\|-] [--mode m] [--dry-run] [-f json]` | Copy a GitHub PR's comments into this review from GitHub REST JSON on stdin (see Mirroring a GitHub PR below). Re-runnable: only comments not yet mirrored are added. |
| `edit <id> <uuid> "text" [--force]` | Rewrite a comment or reply you wrote - `<uuid>` is either kind's ID, as `comments` prints them (a reply's is in parentheses after its author). Marked edited in the web UI and `comments`. Prefer it to a second reply that corrects the first. Refuses text a human wrote unless `--force` (use only when they asked), and mirrored GitHub text always. |
| `retract <id> <uuid> [--force]` | Delete a comment or reply you wrote, e.g. a reply posted on the wrong thread. A comment takes its thread with it, so one anyone but an agent replied to needs `--force`, as does anything a human or GitHub user wrote. |
| `resolve <id> <comment-uuid> [--reopen]` | Mark a thread resolved, or unresolved again. Resolving is the reviewer's call once they've read your reply - only do it when they've asked you to. |
| `since-approval <id> [-f json]` | What changed since the PR's latest approval, e.g. after an `update` reset it: the files whose changes are the same, the diff then and now of each file whose changes differ, and files added to or dropped from the PR. Read-only. Fails when the PR was never approved or its latest review requested changes. |
| `approve <id> "message" [-a author]` | Approve the PR, recorded as a review summary by `-a` (default `claude`); the message says what you checked. **Only when the user asked you to** - see Approving below. |
| `since-reviewed <id> [-c sha] [-f json]` | The reviewed marks (files, on the PR's diff or on one commit, and commit messages) whose changes differ from the ones they were made on: the diff or message then and now, or a note that the commit left the PR. `-c` limits it to marks on one commit (a sha prefix). Read-only. Marks made before the CLI stored the diff show it as not recorded. |
| `mark-reviewed <id> [files...] [-c sha] [-m] [--stale]` | Mark files reviewed on the PR's diff, or on commit `-c`; `-c` with no files marks the whole commit (message and files); `-m` marks its message; `--stale` re-marks every stale mark (on `-c` only, if given) that still has changes. **Only when the user asked you to** - see Approving below. |
| `authors list` / `add <name> --kind human\|agent` / `edit <name>` / `remove <name>` / `set-default <name>` | Manage the roster of reviewer/agent identities replies get attributed to. |
| `update <id> [-t title] [-d description] [-b base] [-h head] [-r repo]` | Re-diff after new commits; resets status to pending, except that an approval stays when the PR's changes are the same (a rebase or a reworded commit message; whitespace counts). Relocates comments and the web UI's "reviewed" marks onto rewritten SHAs, so a rebase/amend doesn't reset them - a file mark stays current while the file's changes are the same, and follows them to another commit when a commit is split - and lists any open thread it couldn't re-anchor (see below). `-t` retitles the PR and `-d` replaces its description (markdown, rendered in the web UI - omit to keep the current one, `-d ""` to clear it). `-b` retargets it at a new base branch, `-h` repoints it at a new head branch; either re-diffs and relocates. Warns when PRs stacked on this one are left on its old commits (run `restack`). `-r` moves the PR to another checkout of its repo (saved as its `repo_path`), e.g. after its worktree was removed. Without `-r`, run in another clone of the PR's project (one whose `origin` remote has the same URL, such as `dashboard-2` for a PR created in `dashboard`), it moves the PR to that clone when the clone has both of the PR's branches, and otherwise prints a warning and diffs the PR's own checkout; another worktree of the same repository shares its branches, so the PR stays where it is. Refs are validated first (both of them, in the new checkout, when `-r` moves it), and base can't equal head. |
| `watch <id> [--until ...]` | Block until feedback arrives. Default `--until feedback_given`. |
| `restack <id> [-r repo]` | Rebase every PR stacked above `<id>` onto its parent's current branch (top-down, `git rebase --onto` from each PR's recorded fork point), re-diff them and relocate their comments. `<id>` itself doesn't move. Needs a clean working tree; stops and leaves the branch untouched on a conflict. A restacked PR keeps its review status if its diff is unchanged. |
| `close <id> [--merged] [--delete-branch [--force]] [-y]` | Close a PR. `--merged` records that its branch was merged elsewhere (claude-reviewer never merges); without it the PR is abandoned. PRs stacked directly on it move to its base branch: with `--merged` they are rebased onto it (cutting at this PR's tip, so a squash merge works), re-diffed, and the PRs above them restacked; without it they are only retargeted, keeping this PR's commits. `--merged` with stacked PRs needs a clean working tree; on a conflict it leaves the PR open and prints the commands to finish by hand. `--delete-branch` then deletes the PR's local branch (`git branch -D`), but keeps it, printing why, when it has commits past the PR's last `update` (`--force` overrides) or is checked out in a worktree; on an already-closed PR it only deletes the branch. Remove a worktree on the branch before closing, or the branch is kept. `-y` skips the confirmation prompt; without it, the command fails when stdin ends without an answer, as it does when run from a tool rather than a terminal, so always pass `-y`. |
| `delete <id> [-f]` | Wipe a PR entirely. `-f` skips the confirmation prompt, which fails when stdin ends without an answer. |
| `serve [--dev] [-p port]` | Start the web UI from the clone the CLI runs from (default port 41729); `--dev` runs the Next.js dev server. Only ever suggest this to the human, don't run it yourself. |
| `serve --check [-p port]` | Report whether the web UI is reachable; exits 0/1, starts nothing. Safe to run yourself. |
| `open [id] [-p port]` | Open the dashboard (or PR `id`) in a browser if the web UI is already running; otherwise reports that and suggests `serve` — never starts anything itself. Popping open a browser tab is still visible on the human's screen, so only run this when they've explicitly asked you to open/show the review UI. |
| `stop` | Stop the web UI. |
| `completion zsh\|bash` | Print a shell completion script for the human's shell. Not needed by agents. |

Full flag list: `claude-reviewer <command> --help`.

## Approving

You don't approve PRs as part of the review loop: the human's approval is the point
of the review. Approve only when the user asks you to in this conversation. The usual
case is an approval an `update` reset - the user approved, then a rebase or a fix
changed the PR's changes, and they ask whether the approval still holds:

1. `since-approval <id>` lists what changed since the approval: files with the same
   changes, the diff then and now of each file that differs, and files added or
   dropped.
2. Read every difference. Report it to the user: which differences only follow from
   the rebase (e.g. context lines from the base branch, a conflict resolved the same
   way) and which change behavior, so they need the reviewer's eyes again.
3. If the user asked you to re-apply the approval and nothing changed behavior,
   `approve <id> "Re-applied the approval of <date>: <what differed and why it's the
   same change>"`. Otherwise leave the PR pending and say which files need review.

When in doubt, don't approve - ask. Asking "can I approve this?" in the middle of a
task is not the user asking you to.

Reviewed marks work the same way. An `update` that changes a file's changes leaves
the marks made on them stale, on the PR's diff or on one commit, and a reword leaves
a commit-message mark stale. When the user asks you to re-mark them:

1. `since-reviewed <id>` (`-c <sha>` for one commit) lists the stale marks, each with
   the diff or message then and now.
2. Report each difference as above.
3. Re-mark only the ones the user agreed to: `mark-reviewed <id> <files...> [-c sha]`,
   `mark-reviewed <id> -c <sha> -m` for a message, or `mark-reviewed <id> --stale` when
   the user asked for all of them.

## Mirroring a GitHub PR

When a branch also has a GitHub PR, `mirror` copies its review comments, review
bodies and conversation comments into the local review, so you can work through
them (`comments`, `reply`, the web UI) like local ones. There's no sync: pipe in
what `gh` returns, and re-run the same pipe later to pick up new comments.

```bash
{ gh api --paginate repos/OWNER/REPO/pulls/N/comments; gh api --paginate repos/OWNER/REPO/pulls/N/reviews; gh api --paginate repos/OWNER/REPO/issues/N/comments; } | claude-reviewer mirror <id>
```

- Each GitHub user becomes the author `github:<login>` (kind `agent` for bots).
  That prefix is the convention: `comments` tags them `[by github:<login>]`, and
  the web UI badges them and links to the original.
- Every mirrored comment and reply keeps its GitHub URL (`source_url` in
  `-f json`), which is also how re-runs know what's already there.
- Inline comments are anchored on the local diff; outdated ones, or ones whose
  line isn't in it, come in `[orphaned]` - `move` them if they still apply.
- Skipped: file-level comments, pending/dismissed reviews, empty reviews, and
  replies whose thread starts outside the input. Resolved state isn't copied
  (the REST API doesn't expose it).
- Your local `reply` doesn't reach GitHub. To answer the reviewer there, post
  it with `gh` yourself, when the user asks you to.
- Use `--dry-run` first to see what would be added.

## Things that trip people up

- **"Not a git repository" / base==head error**: you're on `main` with nothing to
  diff, or tried to PR a branch against itself. Create a feature branch first.
- **PR created but review URL 404s**: `serve --check` would have caught this — run
  it before handing over any URL, not just after a 404 report. Either way, don't
  start the server yourself; ask the human to run `claude-reviewer serve` (or
  `serve --dev`). Spinning up a local server on their machine is their decision to make, not yours.
- **Human says `serve` errored with "Port already in use"**: that's not a real
  error — it means the web UI was already running. Reassure them, no action needed.
- **Server was running last session but isn't now**: the web UI process doesn't
  survive a reboot or a closed terminal. `watch`/`comments`/`list` keep
  working fine in this case — they talk to SQLite directly, not the server — which is
  exactly why "the CLI works" doesn't mean the review link does. `serve --check` is
  the one command that actually answers the question; run it if in doubt.
- **`update` didn't pick up your fix**: `update` diffs `base_ref..head_ref` from git,
  not from memory — make sure the fix is actually committed, not just staged.
- **PR was opened against the wrong base or head branch, or the title no longer
  fits**: don't close and recreate it (you'd lose the comments) — `update <id>
  -b <base>` / `-h <head>` / `-t "New title"` fixes any of them in place, keeping
  the review thread. `-h` is the one to reach for when the work was redone on a
  fresh branch and you want the existing review to follow it.
- **Approving is the reviewer's call**: run `approve` (or `mark-reviewed`) only when the user, in this
  conversation, asked you to approve this PR or to re-apply its approval - never on
  your own initiative, after addressing feedback, because review is taking long, or
  to unblock a merge. See Approving below.
- **Don't push for a GitHub merge before `approved`**: if status is still `pending`,
  nobody has reviewed it yet; if `changes_requested`, address the comments and
  `update` first.
- **`close --merged` stops on a conflict**: rebasing a stacked PR onto the base
  branch conflicted. The closed PR stays open and nothing moved for that PR; run the
  printed `git rebase --onto ...` and `update <child> --base <base>` (or `restack`),
  then run `close --merged` again.
- **Comments reference a deleted line**: old-side comments anchor to the diff's
  "before" tree, which may no longer exist in the working tree — `comments` still
  shows the right `file:line`, trust that over grepping the current file.
- **PR's repository/worktree was deleted under it**: a PR created inside a throwaway
  worktree keeps pointing at that path, so once it's removed nothing git-backed works
  — no `update`, no `restack`, and the web UI shows the PR read-only with a banner
  saying so. If the branch still exists in another checkout (the main clone, or a
  fresh worktree), `update <id> -r <that checkout>` moves the PR there and keeps its
  whole review thread. Run from another clone of the same `origin` repository that
  has the branch, `update <id>` moves it there without `-r`. Only if the work is gone for good is the fix `delete <id>`
  (there's a Delete button on the PR page too, which works in this state). Best
  avoided: move or clean the PR up when you tear its worktree down.

## Multiple PRs / multiple agents at once

Each PR is independent, so parallel work is just parallel terminals or parallel Claude
sessions, each on its own branch and PR id — the human reviews all of them from the
same `localhost:41729` dashboard:

```bash
# terminal / agent 1
claude-reviewer create -t "Auth" -b main -h feature/auth
claude-reviewer watch <auth-pr-id>

# terminal / agent 2
claude-reviewer create -t "API" -b main -h feature/api
claude-reviewer watch <api-pr-id>
```

If this session is one of several concurrent agents on the same checkout, prefer a
git worktree per branch so `create`/`update` don't race on uncommitted changes in a
shared working tree. Remember that the PR outlives the worktree, and its recorded
repo path can't be moved afterwards: close or `delete` each PR before tearing its
worktree down. With `close --delete-branch`, remove the worktree first (the branch
is kept while it's checked out), then run the close from the main checkout with
`-r <main checkout>`.

## Stacked PRs

When a change is big enough to split into reviewable steps that build on each other,
stack them: each PR's base is the previous PR's branch. Nothing extra is recorded - a
PR's parent is simply the open PR whose head branch is its base branch.

```bash
git checkout -b feat/schema main   # ...commit...
claude-reviewer create -t "Schema"           # base: main
git checkout -b feat/api           # ...commit...
claude-reviewer create -t "API"              # auto-detected: stacks on feat/schema
```

- **Addressing feedback on a lower PR**: amend/fixup its branch, `update` it, then
  `restack <that pr>` to rebase everything above it onto the new commits. `update`
  and `show` both flag PRs that need it. Don't rebase the upper branches by hand onto
  the new tip - `git rebase <parent>` replays the parent's old commits too.
- **Merging**: bottom-up, on GitHub. Once the bottom PR has landed, `close <id>
  --merged` rebases the next one onto the base branch and restacks the rest, so it
  can be pushed and merged in turn.
- **Opting out**: pass `-b main` to `create` to target the default branch even though
  your branch sits on another PR's.
