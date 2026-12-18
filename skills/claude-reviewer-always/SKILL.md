---
name: claude-reviewer-always
description: Use this BEFORE declaring any non-trivial coding task complete, before `git push`, before opening a GitHub pull request, or before merging a feature branch into main/master — ask the user whether to open a local claude-reviewer PR for review first, instead of treating the diff as already trustworthy. Trigger on finishing a feature, bugfix, or refactor that touches more than a couple of lines, wrapping up a multi-file change, or any point where you'd otherwise just say "done, ready to merge." Skip only for one-off throwaway scripts or exploratory edits nobody will look at again. This is the standing-habit companion to the `claude-reviewer` skill (which does the actual create/watch/reply mechanics) — install this one at the user level (`~/.claude/skills`) so it applies across every project, not just ones that spell it out in their CLAUDE.md.
---

# claude-reviewer-always: default to a review checkpoint

Most "AI wrote 40 files and I skimmed it, LGTM" incidents happen because there's no
natural pause between "the agent finished" and "the code is trusted." This skill *is*
that pause. It doesn't do the review itself — it makes sure the question gets asked
before code slides past you into main or into a GitHub PR your collaborators will see.

The habit: **finish the work, then stop and ask, before declaring victory or pushing
anything.** Don't wait for the user to remember claude-reviewer exists.

## When to actually ask

Ask when the change is heading somewhere that matters:

- going to production, or on a path that eventually will
- touched by, or visible to, more than one person
- likely to be maintained past this conversation
- about to be pushed, PR'd on GitHub, or merged into a shared branch

Don't ask (just proceed) when it's clearly disposable:

- a one-off script or throwaway repro you're about to delete
- pure exploration/spike work the user explicitly framed as "just try something"
- the user already said "skip review" for this task — don't re-litigate it on every
  follow-up message in the same task; a fresh ask is only warranted for the *next*
  distinct piece of work

When genuinely unsure which bucket it's in, ask — a skipped review is cheap to redo,
a merged mistake isn't.

## What to check before asking

1. **Is claude-reviewer even available?** `command -v claude-reviewer` (or check for
   it having been used earlier in this session/repo). If it's not installed, don't
   block on it — mention it once ("I can set up a local review checkpoint with
   claude-reviewer, want me to?") and fall back to whatever the user's normal flow is
   if they'd rather not install anything right now.
2. **Is the web UI actually reachable?** `claude-reviewer serve --check` — no side
   effects, just reports and exits 0/1. `list`/`status`/`comments` talk straight to
   SQLite and work fine even when the server is down, so don't take the CLI working
   as evidence the review link will. If the check says it's down, fold that into the
   same message rather than a separate round trip: "...and you'll need to run
   `claude-reviewer serve` first — that's your call, not something I'll start myself."
3. **Is there already an open PR for this branch?** `claude-reviewer list -s pending`
   and `claude-reviewer list -s changes_requested` (both auto-scope to the current
   repo). If one exists, don't ask to create a new one — say so and offer to `update`
   the existing PR instead. If the new work is a *separate step built on top of* an
   open PR's branch (you branched off it), offer a stacked PR instead: `create`
   stacks it on that PR automatically, so each step gets reviewed on its own.
4. **Is the change actually committed?** claude-reviewer diffs `base..head` from git,
   not the working tree. Commit first if you haven't.
5. **Have the fast checks passed?** Lint, typecheck and unit tests, yes — but don't
   hold the question (or the PR) for e2e, integration or other slow suites. Ask now,
   run those while the human reviews, and `update` the PR if one fails. Never end a
   turn with "I'll open the PR once the checks pass."

## How to ask

Keep it to one line, at the natural end of the turn — not a wall of justification:

> "This touches auth handling across 4 files — want me to open a claude-reviewer PR
> for local review before we go further?"

If yes, hand off to the **`claude-reviewer`** skill for the actual mechanics
(create → watch → comments → reply → update → close). Don't duplicate that command
reference here.

If no, proceed with whatever the user asked for next (commit as-is, push, open the
GitHub PR directly, etc.) without nagging again for this same unit of work.

## Why local review before GitHub, specifically

If the eventual destination is a GitHub PR, treat claude-reviewer as the pre-flight
gate, not a replacement: iterate locally first, let the human catch the "wrong
approach, try again" round trips in private, then push the *polished* result as the
GitHub PR. Collaborators see the reviewed diff, not the seventeen attempts it took to
get there. Once the GitHub PR is merged, `claude-reviewer close <id> --merged
--delete-branch --yes` records that locally and deletes the local branch; claude-reviewer itself never merges.

## Failure mode to avoid

Don't turn this into review-theater: asking the question and then merging on `pending`
status anyway, or treating "I opened a PR" as equivalent to "it was reviewed." The
point is the human's comments and an explicit `approved` status — if they haven't
looked yet, the work isn't done, it's just parked.

The same goes for `claude-reviewer approve`: approving your own PR is not a review.
Run it only when the user, in this conversation, asks you to approve that PR - for
example to re-apply an approval a rebase reset, after checking `since-approval` -
and never to unblock your own work. `claude-reviewer mark-reviewed` follows the same
rule: re-mark reviewed files or commit messages only when the user asks, after
checking `since-reviewed`.
