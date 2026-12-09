"""CLI commands for Claude Reviewer."""

from __future__ import annotations

import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import time
import webbrowser
from dataclasses import replace
from pathlib import Path
from typing import Any, NamedTuple

import click
from git import GitCommandError
from rich.console import Console
from rich.padding import Padding
from rich.panel import Panel
from rich.syntax import Syntax
from rich.table import Table

from . import database as db
from .comment_relocation import capture_anchor, relocate_comments
from .git_ops import GitOps
from .github_mirror import GITHUB_AUTHOR_PREFIX, MirrorItem, Skipped, parse_payload
from .github_mirror import plan as plan_mirror
from .models import (
    OPEN_PR_STATUSES,
    Comment,
    CommentAnchor,
    CommentRelocationStatus,
    CommentReply,
    CommentResolutionMode,
    PRStatus,
    PullRequest,
    RepoConversation,
    RepoConversationMessage,
    StackEntry,
    UpdatePRDiffResult,
)
from .suggestions import ProseSegment, parse_comment

console = Console()

# GitHub-style status colors
STATUS_COLORS = {
    PRStatus.PENDING: "#d29922",  # GitHub yellow
    PRStatus.APPROVED: "#3fb950",  # GitHub green
    PRStatus.CHANGES_REQUESTED: "#f85149",  # GitHub red
    PRStatus.MERGED: "#a371f7",  # GitHub purple
    PRStatus.CLOSED: "#8b949e",  # GitHub gray
}


def print_comment(
    c: Comment,
    replies: list[CommentReply] | None = None,
    indent: str = "  ",
    in_preview: bool = False,
) -> None:
    """Print a single comment as a scannable location header + indented content.

    highlight=False avoids Rich's automatic ReprHighlighter, which otherwise
    bolds numbers/brackets/parens inside the file path and content, producing
    jumbled, inconsistent coloring.

    in_preview: the comment was made on a commit of the web UI's autosquash
    preview - see _in_autosquash_preview.
    """
    side_note = " [dim]\\[old-side][/dim]" if c.line_type == "old" else ""
    preview_note = ", autosquash preview" if in_preview else ""
    commit_note = f" [dim]\\[{c.commit_sha[:7]}{preview_note}][/dim]" if c.commit_sha else ""
    resolved_note = " [dim]\\[resolved][/dim]" if c.resolved else ""
    orphaned_note = (
        " [yellow]\\[orphaned][/yellow]" if c.status == CommentRelocationStatus.ORPHANED else ""
    )
    # Only flagged for the non-default modes, so the common "just fix it"
    # case stays uncluttered - see CommentResolutionMode.
    # A mirrored comment always says who wrote it - the reviewer to answer
    # is on GitHub, not here.
    author_note = (
        f" [green]\\[by {c.author or 'agent'}][/green]"
        if c.author_kind == "agent"
        else f" [blue]\\[by {c.author}][/blue]" if _is_mirrored_author(c.author) else ""
    )
    mode_note = {
        CommentResolutionMode.DISCUSS: " [yellow]\\[discuss][/yellow]",
        CommentResolutionMode.FIX_IF_AGREED: " [yellow]\\[fix-if-agreed][/yellow]",
    }.get(c.resolution_mode, "")
    if c.target_type == "commit_message":
        location = "[cyan]commit message[/cyan]"
    elif c.target_type == "review_summary":
        location = {
            "approve": "[green]approved[/green]",
            "comment": "[cyan]PR comment[/cyan]",
        }.get(c.review_action or "", "[red]changes requested[/red]")
    else:
        line_ref = (
            f"{c.line_number}-{c.end_line_number}"
            if c.end_line_number != c.line_number
            else str(c.line_number)
        )
        location = f"[cyan]{c.file_path}:{line_ref}[/cyan]"
    edited_note = " [dim]\\[edited][/dim]" if c.edited_at else ""
    console.print(
        f"{indent}{location}{side_note}{commit_note}{author_note}{mode_note}{orphaned_note}"
        f"{resolved_note}{edited_note}  [dim]· {c.uuid}[/dim]",
        highlight=False,
    )
    if c.source_url:
        console.print(f"{indent}  [dim]{c.source_url}[/dim]", highlight=False)
    _print_content(c.content, c.file_path, f"{indent}  ")
    for reply in replies or []:
        author_color = "green" if reply.author_kind == "agent" else "blue"
        # The reply's ID, so `edit`/`retract` can name it.
        reply_edited = " edited" if reply.edited_at else ""
        label = (
            f"{indent}  [{author_color}]↳ {reply.author}[/{author_color}]"
            f" [dim]({reply.uuid}{reply_edited})[/dim][{author_color}]:[/{author_color}]"
        )
        # A reply can carry a suggestion of its own - usually a revised take
        # on one earlier in the thread - so it gets the same rendering.
        if _suggestions_in(reply.content):
            console.print(label, highlight=False)
            _print_content(reply.content, c.file_path, f"{indent}    ")
        else:
            console.print(f"{label} {reply.content}", highlight=False)


def _is_mirrored_author(author: str | None) -> bool:
    return bool(author and author.lower().startswith(GITHUB_AUTHOR_PREFIX))


def _print_content(content: str, file_path: str, indent: str) -> None:
    """Print comment/reply text, with ```suggestion fences as labeled code blocks."""
    for segment in parse_comment(content):
        if isinstance(segment, ProseSegment):
            console.print(f"{indent}{segment.text}", highlight=False)
        else:
            console.print(f"{indent}[bold]Suggested change:[/bold]", highlight=False)
            code = "\n".join(segment.lines)
            lexer = Syntax.guess_lexer(file_path, code=code) if file_path else "text"
            console.print(Padding(Syntax(code, lexer, theme="monokai"), (0, 0, 0, len(indent))))


def _suggestions_in(content: str) -> list[list[str]]:
    return [s.lines for s in parse_comment(content) if not isinstance(s, ProseSegment)]


def _in_autosquash_preview(c: Comment, pr_commits: set[str] | None) -> bool:
    """Whether an active comment is keyed to a commit outside the PR's range.

    That's a commit of the web UI's autosquash preview: the PR's history with
    its fixup!/amend!/squash! commits folded in, built as unreferenced commits.
    The web UI carries such comments over to the real commits once the branch
    is autosquashed (see lib/comment-relocation.ts); until then the commit
    they name is the squashed version of one of the PR's own. Never true
    without the repo (pr_commits None), when there's nothing to compare with.
    """
    return (
        pr_commits is not None
        and c.commit_sha is not None
        and c.status == CommentRelocationStatus.ACTIVE
        and c.commit_sha not in pr_commits
    )


def _comment_json(
    c: Comment, replies: list[CommentReply], in_preview: bool = False
) -> dict[str, Any]:
    """Serialize a comment (+ its replies) for `comments --format json`."""
    return {
        "uuid": c.uuid,
        "file": c.file_path,
        "line": c.line_number,
        "end_line": c.end_line_number,
        "commit_sha": c.commit_sha,
        "in_autosquash_preview": in_preview,
        "target_type": c.target_type,
        "line_type": c.line_type,
        "text": c.content,
        "suggestions": _suggestions_in(c.content),
        "resolved": c.resolved,
        "status": c.status.value,
        "resolution_mode": c.resolution_mode.value,
        "review_action": c.review_action,
        "author": c.author,
        "author_kind": c.author_kind,
        "source_url": c.source_url,
        "edited_at": c.edited_at,
        "replies": [
            {
                "uuid": r.uuid,
                "author": r.author,
                "author_kind": r.author_kind,
                "text": r.content,
                "suggestions": _suggestions_in(r.content),
                "source_url": r.source_url,
                "edited_at": r.edited_at,
            }
            for r in replies
        ],
    }


def get_review_url(pr_uuid: str | None = None, port: int = 41729) -> str:
    """Generate the review URL for a PR, or the dashboard URL if no PR is given."""
    host = os.environ.get("CLAUDE_REVIEWER_HOST", "localhost")
    base = f"http://{host}:{port}"
    return f"{base}/prs/{pr_uuid}" if pr_uuid else base


def _rediff_pr(
    pr: PullRequest, git: GitOps, repo_path: str
) -> tuple[UpdatePRDiffResult, list[Comment]]:
    """Re-diff a PR's current base_ref/head_ref into a new revision and move its
    comments along with it, returning the new revision plus the comments that
    couldn't be re-anchored. Leaves status alone - whether a new revision
    needs re-review is the caller's call."""
    diff = git.get_diff(pr.base_ref, pr.head_ref)
    head_commit = git.get_commit_sha(pr.head_ref)
    base_commit = git.get_commit_sha(pr.base_ref)
    result = db.update_pr_diff(pr.uuid, diff, head_commit, base_commit)
    orphaned = relocate_comments(
        pr.uuid, repo_path, result.old_base_commit, result.old_head_commit, base_commit, head_commit
    )
    return result, orphaned


def _rediff_keeping_review(pr: PullRequest, git: GitOps, repo_path: str) -> bool:
    """Re-diff a PR that moved without its own changes changing - restacked
    onto its parent, or moved to the base branch after its parent closed. Keeps its review
    status when the diff comes out identical (the reviewer has already seen
    exactly this), otherwise resets it to pending. Returns whether it reset."""
    previous_diff = db.get_latest_diff(pr.uuid) or ""
    _rediff_pr(pr, git, repo_path)
    # Trailing whitespace is ignored: the web UI's diffs keep git's final
    # newline and the CLI's don't, and either side may have taken the last one.
    if (db.get_latest_diff(pr.uuid) or "").rstrip() == previous_diff.rstrip():
        return False
    db.update_pr_status(pr.uuid, PRStatus.PENDING)
    return True


def _detect_default_base(git: GitOps, repo_path: Path) -> str:
    """The repo's default branch: origin's HEAD, else a conventionally named
    local branch, else "main"."""
    remote_info = subprocess.run(
        ["git", "remote", "show", "origin"],
        cwd=repo_path,
        capture_output=True,
        text=True,
        check=False,  # Don't raise on error, just continue to next method
    ).stdout
    for line in remote_info.split("\n"):
        if "HEAD branch:" in line:
            remote_default = line.split(":")[1].strip()
            if remote_default:
                return remote_default

    local_branches = git.get_branches()
    for name in ["main", "master", "trunk", "development"]:
        if name in local_branches:
            return name

    return "main"


def _detect_stack_parent(
    git: GitOps, repo_path: str, head_ref: str, default_base: str
) -> PullRequest | None:
    """The open PR whose branch `head_ref` was cut from, so a new PR stacks on
    it rather than on the default branch. Of several (a chain a <- b <- head),
    the nearest one: the candidate every other candidate is an ancestor of.
    A PR branch with nothing beyond the default branch doesn't count - every
    branch descends from that, so it'd match anything."""
    candidates = [
        p
        for p in db.list_open_prs(repo_path)
        if p.head_ref not in (head_ref, default_base)
        and git.resolve_ref(p.head_ref) is not None
        and git.is_ancestor(p.head_ref, head_ref)
        and not git.is_ancestor(p.head_ref, default_base)
    ]
    return next(
        (c for c in candidates if all(git.is_ancestor(o.head_ref, c.head_ref) for o in candidates)),
        None,
    )


def _is_stale(git: GitOps, parent: PullRequest, child: PullRequest) -> bool:
    """Whether the parent's branch has moved (amended, rebased or extended)
    since the child was cut from it, so the child needs restacking."""
    return not git.is_ancestor(parent.head_ref, child.head_ref)


def _order_by_stack(prs: list[PullRequest]) -> list[tuple[PullRequest, int]]:
    """Reorder a PR listing so each stacked PR sits directly under its parent,
    paired with its depth. Only parents in the listing count; everything else
    keeps its place."""
    open_prs = [p for p in prs if p.status in OPEN_PR_STATUSES]

    def parent_of(pr: PullRequest) -> PullRequest | None:
        if pr.status not in OPEN_PR_STATUSES:
            return None
        return next(
            (
                p
                for p in open_prs
                if p.uuid != pr.uuid and p.repo_path == pr.repo_path and p.head_ref == pr.base_ref
            ),
            None,
        )

    children: dict[str, list[PullRequest]] = {}
    roots: list[PullRequest] = []
    for pr in prs:
        parent = parent_of(pr)
        if parent:
            children.setdefault(parent.uuid, []).append(pr)
        else:
            roots.append(pr)

    ordered: list[tuple[PullRequest, int]] = []
    seen: set[str] = set()

    def emit(pr: PullRequest, depth: int) -> None:
        if pr.uuid in seen:
            return
        seen.add(pr.uuid)
        ordered.append((pr, depth))
        for child in children.get(pr.uuid, []):
            emit(child, depth + 1)

    # The trailing pass picks up a branch cycle, which has no root to hang from.
    for pr in roots + prs:
        emit(pr, 0)
    return ordered


@click.group()
@click.version_option()
def main() -> None:
    """Claude Reviewer - Local PR review system for Claude Code."""
    # Initialize database on first run
    db.init_db()


@main.command()
@click.option("--title", "-t", required=True, help="PR title")
@click.option("--description", "-d", default="", help="PR description")
@click.option("--base", "-b", default=None, help="Base branch (default: auto-detect main/master)")
@click.option("--head", "-h", default=None, help="Head branch (default: current branch)")
@click.option("--repo", "-r", default=".", help="Path to git repository")
@click.option("--port", "-p", default=41729, help="Port for review URL (default: 41729)")
def create(
    title: str,
    description: str,
    base: str | None,
    head: str | None,
    repo: str,
    port: int,
) -> None:
    """Create a new PR for review."""
    try:
        repo_path = Path(repo).resolve()
        git = GitOps(str(repo_path))

        # Get head branch (default to current)
        head_ref = head or git.get_current_branch()

        # Auto-detect base branch if not provided: the branch of an open PR
        # this one was cut from (stacking on it), else the default branch.
        if not base:
            base = _detect_default_base(git, repo_path)
            parent = _detect_stack_parent(git, str(repo_path), head_ref, base)
            if parent:
                base = parent.head_ref
                console.print(
                    f"[dim]Stacking on PR #{parent.uuid} ({base}) - "
                    "pass --base to target another branch[/dim]"
                )
            else:
                console.print(f"[dim]Auto-detected base branch: {base}[/dim]")

        if head_ref == base:
            console.print(
                f"[red]Error: Head branch '{head_ref}' is the same as base branch '{base}'[/red]"
            )
            sys.exit(1)

        # Get commit SHAs
        base_commit = git.get_commit_sha(base)
        head_commit = git.get_commit_sha(head_ref)

        # Get diff
        diff = git.get_diff(base, head_ref)
        if not diff.strip():
            console.print(f"[yellow]Warning: No changes between {base} and {head_ref}[/yellow]")

        # Create PR in database
        pr_uuid = db.create_pr(
            repo_path=str(repo_path),
            title=title,
            description=description,
            base_ref=base,
            head_ref=head_ref,
            base_commit=base_commit,
            head_commit=head_commit,
            diff=diff,
        )

        review_url = get_review_url(pr_uuid, port)

        # Check if web UI is running and add appropriate message
        web_ui_status = ""
        if not is_web_ui_running(port):
            web_ui_status = (
                "\n\n[yellow]⚠ Web UI is not running.[/yellow]\n"
                "[dim]Start it with: claude-reviewer serve[/dim]"
            )

        console.print(
            Panel(
                f"[green]PR #{pr_uuid} created successfully[/green]\n\n"
                f"Title: {title}\n"
                f"Branch: {head_ref} -> {base}\n"
                f"\n[bold]Review URL:[/bold] {review_url}"
                f"{web_ui_status}",
                title="New PR Created",
            )
        )

    except ValueError as e:
        console.print(f"[red]Error: {e}[/red]")
        sys.exit(1)


@main.command()
@click.argument("pr_id")
def status(pr_id: str) -> None:
    """Check the status of a PR."""
    pr = db.get_pr_by_uuid(pr_id)
    if not pr:
        console.print(f"[red]Error: PR '{pr_id}' not found[/red]")
        sys.exit(1)

    color = STATUS_COLORS.get(pr.status, "white")
    console.print(f"[{color}]{pr.status.value}[/{color}]")


@main.command()
@click.argument("pr_id")
@click.option(
    "--format", "-f", "output_format", type=click.Choice(["text", "json"]), default="text"
)
@click.option("--unresolved", "-u", is_flag=True, help="Show only unresolved comments")
def comments(pr_id: str, output_format: str, unresolved: bool) -> None:
    """Get comments for a PR with file/line references.

    Shows both review summaries (from Submit Review) and inline comments.
    """
    pr = db.get_pr_by_uuid(pr_id)
    if not pr:
        console.print(f"[red]Error: PR '{pr_id}' not found[/red]")
        sys.exit(1)

    reviews = db.get_reviews(pr_id)
    comments_with_replies = db.get_comments_with_replies(pr_id, unresolved_only=unresolved)
    try:
        pr_commits: set[str] | None = _pr_commits(GitOps(pr.repo_path), pr)
    except (ValueError, GitCommandError):
        pr_commits = None  # repo gone - comments still list, just unlabelled

    if output_format == "json":
        output = {
            "pr_id": pr_id,
            "reviews": [
                {
                    "action": r["action"],
                    "summary": r["summary"],
                    "created_at": r["created_at"],
                }
                for r in reviews
            ],
            "comments": [
                _comment_json(c, replies, _in_autosquash_preview(c, pr_commits))
                for c, replies in comments_with_replies
            ],
        }
        print(json.dumps(output, indent=2))
    else:
        # Show review summaries first (these are always important)
        if reviews:
            console.print("[bold]Review Summary:[/bold]")
            for r in reviews:
                action_color = "green" if r["action"] == "approve" else "yellow"
                action_label = "Approved" if r["action"] == "approve" else "Changes Requested"
                console.print(f"  [{action_color}]{action_label}[/{action_color}]", end="")
                if r["summary"]:
                    console.print(f": {r['summary']}")
                else:
                    console.print()
            console.print()

        # Show inline comments
        if comments_with_replies:
            console.print("[bold]Inline Comments:[/bold]\n")
            for c, replies in comments_with_replies:
                print_comment(c, replies, in_preview=_in_autosquash_preview(c, pr_commits))
                console.print()
        elif not reviews:
            console.print("[dim]No comments or reviews found[/dim]")


@main.command("list")
@click.option("--repo", "-r", default=None, help="Filter by repository path")
@click.option(
    "--status",
    "-s",
    type=click.Choice(["pending", "approved", "changes_requested", "merged", "closed"]),
    default=None,
)
@click.option("--limit", "-l", default=20, help="Maximum number of PRs to show")
@click.option("--all", "-a", "show_all", is_flag=True, help="Show PRs from all repositories")
def list_prs(repo: str | None, status: str | None, limit: int, show_all: bool) -> None:
    """List PRs.

    By default, shows PRs for the current repository only.
    Use --all to show PRs from all repositories.
    """
    status_filter = PRStatus(status) if status else None

    # Determine repo path filter
    repo_path = None
    if repo:
        repo_path = str(Path(repo).resolve())
    elif not show_all:
        # Try to detect current git repo scope
        cwd = Path.cwd()
        # Use simple git check without invoking subprocess if possible or just let it fail
        # But we need to be safe if git is not installed or not in repo
        try:
            git_root = subprocess.run(
                ["git", "rev-parse", "--show-toplevel"],
                cwd=cwd,
                capture_output=True,
                text=True,
                check=False,
            ).stdout.strip()

            if git_root:
                repo_path = str(Path(git_root).resolve())
        except FileNotFoundError:
            # Git executable not found
            pass

    prs = db.list_prs(repo_path=repo_path, status=status_filter, limit=limit)

    if not prs:
        if repo_path:
            console.print(f"[dim]No PRs found for repository: {repo_path}[/dim]")
            console.print("[dim]Use --all to see PRs from other repositories[/dim]")
        else:
            console.print("[dim]No PRs found[/dim]")
        return

    title_text = (
        "Pull Requests" if show_all or not repo_path else f"Pull Requests ({Path(repo_path).name})"
    )
    table = Table(title=title_text)
    table.add_column("ID", style="cyan")
    table.add_column("Title", style="white")
    table.add_column("Branch", style="dim")
    table.add_column("Status", style="bold")
    table.add_column("Updated", style="dim")

    for pr, depth in _order_by_stack(prs):
        color = STATUS_COLORS.get(pr.status, "white")
        stack_prefix = "  " * (depth - 1) + "└─ " if depth else ""
        table.add_row(
            pr.uuid,
            stack_prefix + pr.title[:40] + ("..." if len(pr.title) > 40 else ""),
            pr.head_ref,
            f"[{color}]{pr.status.value}[/{color}]",
            str(pr.updated_at)[:16] if pr.updated_at else "-",
        )

    console.print(table)


@main.command()
@click.argument("pr_id")
@click.option(
    "--merged",
    is_flag=True,
    help="Record the PR as merged elsewhere (e.g. on GitHub) instead of abandoned",
)
@click.option(
    "--delete-branch",
    is_flag=True,
    help="Delete the PR's local branch after closing it",
)
@click.option(
    "--force",
    is_flag=True,
    help="With --delete-branch: delete it even if it has commits the PR doesn't",
)
@click.option("--yes", "-y", is_flag=True, help="Close without asking for confirmation")
@click.option("--repo", "-r", default=None, help="Path to git repository")
def close(
    pr_id: str,
    merged: bool,
    delete_branch: bool,
    force: bool,
    yes: bool,
    repo: str | None,
) -> None:
    """Close a PR. Pass --merged once its branch has landed elsewhere.

    claude-reviewer never merges anything: push an approved branch and merge
    it on GitHub (or wherever), then close the PR here with --merged.

    PRs stacked directly on this one are retargeted at its base branch. With
    --merged they are also rebased onto that branch, leaving out this PR's
    commits, and the PRs stacked above them are restacked. If a rebase fails,
    the PR stays open so the close can be run again once it's resolved.

    --delete-branch then deletes the PR's local branch (`git branch -D`), but
    keeps it when it has commits the PR doesn't (unless --force) or is checked
    out somewhere. On a PR that's already closed it only deletes the branch.
    """
    pr = db.get_pr_by_uuid(pr_id)
    if not pr:
        console.print(f"[red]Error: PR '{pr_id}' not found[/red]")
        sys.exit(1)

    repo_path = repo or pr.repo_path

    if pr.status in (PRStatus.MERGED, PRStatus.CLOSED):
        console.print(f"[yellow]PR '{pr_id}' is already {pr.status.value}[/yellow]")
        if delete_branch:
            if not yes and not click.confirm(f"Delete its branch {pr.head_ref}?"):
                return
            if not _delete_pr_branch(pr, repo_path, force):
                sys.exit(1)
        return

    action = "close" if not merged else "close as merged"
    if delete_branch:
        action += f" and delete branch {pr.head_ref} of"
    if not yes and not click.confirm(
        f"Are you sure you want to {action} PR #{pr_id} '{pr.title}'?"
    ):
        return

    children = db.get_child_prs(pr)
    if children:
        if not Path(repo_path).is_dir():
            # Nothing to rebase or re-diff without the checkout; just point the
            # stacked PRs at the branch this one was headed for.
            for child in children:
                db.update_pr_metadata(child.uuid, base_ref=pr.base_ref)
                console.print(
                    f"[dim]Retargeted PR #{child.uuid} ({child.head_ref}) at {pr.base_ref}[/dim]"
                )
        elif merged:
            if not _rebase_children_onto_base(pr, children, repo_path):
                console.print(
                    f"[yellow]PR #{pr_id} was left open. Run `claude-reviewer close {pr_id} "
                    "--merged` again once the rebase is resolved.[/yellow]"
                )
                sys.exit(1)
        else:
            git = GitOps(repo_path)
            for child in children:
                db.update_pr_metadata(child.uuid, base_ref=pr.base_ref)
                reset = _rediff_keeping_review(replace(child, base_ref=pr.base_ref), git, repo_path)
                note = " (diff changed - status reset to pending)" if reset else ""
                console.print(
                    f"[dim]Retargeted PR #{child.uuid} ({child.head_ref}) at {pr.base_ref}{note}[/dim]"
                )

    db.update_pr_status(pr_id, PRStatus.MERGED if merged else PRStatus.CLOSED)
    console.print(f"[green]PR #{pr_id} {'closed as merged' if merged else 'closed'}[/green]")
    if delete_branch:
        _delete_pr_branch(pr, repo_path, force)


def _delete_pr_branch(pr: PullRequest, repo_path: str, force: bool) -> bool:
    """Delete a closed PR's local branch. Keeps it, printing what to do
    instead, when it has commits past the PR's recorded head (unless `force`)
    or is checked out in a worktree. Returns whether the branch is gone."""
    branch = pr.head_ref
    if not Path(repo_path).is_dir():
        console.print(
            f"[yellow]Kept branch {branch}: the checkout at {repo_path} no longer exists[/yellow]"
        )
        return False

    git = GitOps(repo_path)
    tip = git.resolve_ref(f"refs/heads/{branch}")
    if tip is None:
        console.print(f"[dim]Branch {branch} is already deleted[/dim]")
        return True

    if not force and pr.head_commit and tip != pr.head_commit:
        console.print(
            f"[yellow]Kept branch {branch}: its tip {tip[:7]} isn't the PR's head "
            f"{pr.head_commit[:7]}, so it has commits the review never included. "
            "Pass --force to delete it anyway.[/yellow]"
        )
        return False

    worktree = git.worktree_for_branch(branch)
    if worktree:
        path, is_main = worktree
        how = (
            "check out another branch there"
            if is_main
            else f"remove that worktree (`git worktree remove {path}`)"
        )
        console.print(
            f"[yellow]Kept branch {branch}: it's checked out at {path}. "
            f"To delete it, {how}, then run `git branch -D {branch}`.[/yellow]"
        )
        return False

    result = git.delete_branch(branch)
    if not result["success"]:
        console.print(f"[red]Couldn't delete branch {branch}: {result['message']}[/red]")
        return False
    console.print(f"[dim]Deleted branch {branch} (was {tip[:7]})[/dim]")
    return True


def _rebase_children_onto_base(
    pr: PullRequest, children: list[PullRequest], repo_path: str
) -> bool:
    """For a PR merged elsewhere: rebase each PR stacked directly on it onto
    its base branch, leaving out its commits, retarget it there, and restack
    the PRs above it. Returns False, leaving the rest untouched, at the first
    rebase that fails."""
    git = GitOps(repo_path)
    if git.has_uncommitted_changes():
        console.print("[red]Error: Repository has uncommitted changes[/red]")
        console.print(
            "[dim]Commit or stash them first - the PRs stacked on this one are rebased "
            f"onto {pr.base_ref}[/dim]"
        )
        return False

    original_ref = _original_ref(git)
    try:
        for child in children:
            upstream = _restack_upstream(git, pr, child)
            if upstream is None:
                console.print(
                    f"[red]Couldn't tell where PR #{child.uuid} ({child.head_ref}) was cut from "
                    f"{pr.head_ref}[/red]"
                )
                console.print(
                    f"[dim]Rebase it by hand (`git rebase --onto {pr.base_ref} "
                    f"<old {pr.head_ref} tip> {child.head_ref}`), then run "
                    f"`claude-reviewer update {child.uuid} --base {pr.base_ref}`[/dim]"
                )
                return False

            result = git.rebase_onto(pr.base_ref, upstream, child.head_ref)
            if not result["success"]:
                console.print(
                    f"[red]Rebasing PR #{child.uuid} ({child.head_ref}) onto {pr.base_ref} "
                    f"failed - it's been left as it was:[/red]\n{result['message']}"
                )
                console.print(
                    f"[dim]Resolve it by hand with `git rebase --onto {pr.base_ref} "
                    f"{upstream[:12]} {child.head_ref}`, then run "
                    f"`claude-reviewer update {child.uuid} --base {pr.base_ref}`[/dim]"
                )
                return False

            db.update_pr_metadata(child.uuid, base_ref=pr.base_ref)
            reset = _rediff_keeping_review(replace(child, base_ref=pr.base_ref), git, repo_path)
            note = " (diff changed - status reset to pending)" if reset else ""
            console.print(
                f"[green]Rebased PR #{child.uuid} ({child.head_ref}) onto {pr.base_ref}{note}[/green]"
            )

            retargeted = db.get_pr_by_uuid(child.uuid)
            assert retargeted is not None
            _, reset_above, failed = _restack_above(git, repo_path, retargeted)
            for c in reset_above:
                console.print(
                    f"[yellow]PR #{c.uuid}'s diff changed while restacking - "
                    "status reset to pending[/yellow]"
                )
            if failed:
                return False
        return True
    finally:
        git.checkout(original_ref)


@main.command()
@click.argument("pr_id")
@click.option("--force", "-f", is_flag=True, help="Force delete without confirmation")
def delete(pr_id: str, force: bool) -> None:
    """Delete a PR and all associated data."""
    pr = db.get_pr_by_uuid(pr_id)
    if not pr:
        console.print(f"[red]Error: PR '{pr_id}' not found[/red]")
        sys.exit(1)

    if not force:
        console.print(
            f"[bold red]Warning: This will permanently delete PR #{pr_id} and all its comments/reviews.[/bold red]"
        )
        if not click.confirm(f"Are you sure you want to delete PR #{pr_id} '{pr.title}'?"):
            console.print("[dim]Aborted[/dim]")
            return

    if db.delete_pr(pr_id):
        console.print(f"[green]PR #{pr_id} deleted[/green]")
    else:
        console.print(f"[red]Failed to delete PR #{pr_id}[/red]")


@main.command()
@click.argument("pr_id")
@click.option(
    "--repo",
    "-r",
    default=None,
    help="Move the PR to another checkout of its repo, e.g. after its worktree was removed "
    "(keeps the current one by default)",
)
@click.option("--title", "-t", default=None, help="New PR title (keeps the current one by default)")
@click.option(
    "--description",
    "-d",
    default=None,
    help="New PR description (keeps the current one by default; pass '' to clear it)",
)
@click.option(
    "--base", "-b", default=None, help="Retarget the PR at a new base branch and re-diff against it"
)
@click.option(
    "--head", "-h", default=None, help="Repoint the PR at a new head branch and re-diff from it"
)
def update(
    pr_id: str,
    repo: str | None,
    title: str | None,
    description: str | None,
    base: str | None,
    head: str | None,
) -> None:
    """Update PR diff after making changes, optionally retitling or retargeting it."""
    pr = db.get_pr_by_uuid(pr_id)
    if not pr:
        console.print(f"[red]Error: PR '{pr_id}' not found[/red]")
        sys.exit(1)

    repo_path = str(Path(repo).resolve()) if repo else pr.repo_path
    # Only a real move is persisted - pointing --repo at the checkout the PR
    # already lives in is just the old one-off override, and stays a no-op.
    new_repo_path = repo_path if repo_path != pr.repo_path else None
    try:
        git = GitOps(repo_path)
    except ValueError:
        console.print(f"[red]Error: Not a git repository: {repo_path}[/red]")
        if not repo:
            console.print(
                "[dim]If the PR's checkout moved or its worktree was removed, point it at "
                "another checkout with --repo[/dim]"
            )
        sys.exit(1)

    base_ref = base or pr.base_ref
    head_ref = head or pr.head_ref

    # Everything is validated before anything mutates, so a bad ref leaves the
    # PR (and its comments) exactly as they were. A new checkout needs both
    # refs checked, even unchanged ones - nothing says it has them.
    if (base or head) and base_ref == head_ref:
        console.print(
            f"[red]Error: Base branch '{base_ref}' is the same as head branch '{head_ref}'[/red]"
        )
        sys.exit(1)
    if (base or new_repo_path) and git.resolve_ref(base_ref) is None:
        console.print(f"[red]Error: Base branch '{base_ref}' not found in {repo_path}[/red]")
        sys.exit(1)
    if (head or new_repo_path) and git.resolve_ref(head_ref) is None:
        console.print(f"[red]Error: Head branch '{head_ref}' not found in {repo_path}[/red]")
        sys.exit(1)

    # Diffing comes first (it's the step that can still fail), so nothing is
    # written until it has succeeded.
    result, orphaned = _rediff_pr(replace(pr, base_ref=base_ref, head_ref=head_ref), git, repo_path)
    db.update_pr_metadata(
        pr_id,
        title=title,
        description=description,
        base_ref=base,
        head_ref=head,
        repo_path=new_repo_path,
    )

    # Reset status to pending for re-review
    db.update_pr_status(pr_id, PRStatus.PENDING)

    changes = ""
    if title:
        changes += f"Title: {title}\n"
    if description is not None:
        changes += "Description: cleared\n" if not description else "Description: updated\n"
    if base:
        changes += f"Base: {pr.base_ref} -> {base_ref}\n"
    if head:
        changes += f"Head: {pr.head_ref} -> {head_ref}\n"
    if new_repo_path:
        changes += f"Repository: {pr.repo_path} -> {new_repo_path}\n"
    if changes:
        changes += "\n"

    console.print(
        Panel(
            f"[green]PR #{pr_id} updated to revision {result.revision}[/green]\n\n"
            f"{changes}"
            f"Status reset to [yellow]pending[/yellow] for re-review",
            title="PR Updated",
        )
    )

    # A resolved thread is done with, so only open ones need re-homing.
    open_orphans = [c for c in orphaned if not c.resolved]
    if open_orphans:
        console.print(
            f"\n[yellow]{len(open_orphans)} open comment thread(s) couldn't be re-anchored"
            " - the code they were on changed too much to follow:[/yellow]"
        )
        for c in open_orphans:
            print_comment(c, db.get_replies(c.uuid))
        console.print(
            f"\n[dim]Where the code moved, run `claude-reviewer move {pr_id} <comment-uuid>"
            " -l FILE:LINE`. Where it's gone, reply explaining why.[/dim]"
        )

    updated_pr = db.get_pr_by_uuid(pr_id)
    assert updated_pr is not None
    _warn_stale_stack(git, updated_pr)


def _print_stack(current: PullRequest, stack: list[StackEntry]) -> None:
    """Print a stack as an indented tree on its root's base branch, marking
    the current PR and any PR whose parent has moved on without it."""
    try:
        git: GitOps | None = GitOps(current.repo_path)
    except ValueError:
        git = None  # repo gone - still show the shape, just not staleness

    console.print(f"\n[bold]Stack[/bold] [dim](on {stack[0].pr.base_ref})[/dim]")
    # Depth-first order means an entry's parent is the latest one seen a level up.
    ancestors: list[PullRequest] = []
    for entry in stack:
        del ancestors[entry.depth :]
        parent = ancestors[-1] if ancestors else None
        ancestors.append(entry.pr)

        pr = entry.pr
        color = STATUS_COLORS.get(pr.status, "white")
        marker = "[bold cyan]→[/bold cyan]" if pr.uuid == current.uuid else " "
        stale = (
            " [yellow]needs restack[/yellow]"
            if git and parent and _is_stale(git, parent, pr)
            else ""
        )
        console.print(
            f"{marker} {'  ' * entry.depth}#{pr.uuid} {pr.title} "
            f"[dim]({pr.head_ref})[/dim] [{color}]{pr.status.value}[/{color}]{stale}"
        )


def _warn_stale_stack(git: GitOps, pr: PullRequest) -> None:
    """After a PR's branch moved, point out any stack edge touching it that now
    needs restacking - its children, which were cut from its old tip, and the
    PR itself if its own parent moved on without it."""
    parent = db.get_parent_pr(pr)
    if parent and _is_stale(git, parent, pr):
        console.print(
            f"\n[yellow]This PR is stacked on PR #{parent.uuid} ({parent.head_ref}), which has"
            f" moved since it was cut. Run `claude-reviewer restack {parent.uuid}`.[/yellow]"
        )

    stale = [c for c in db.get_child_prs(pr) if _is_stale(git, pr, c)]
    if stale:
        console.print(
            f"\n[yellow]{len(stale)} PR(s) stacked on this one still sit on its old commits:[/yellow]"
        )
        for c in stale:
            console.print(f"  PR #{c.uuid} ({c.head_ref}) {c.title}")
        console.print(f"[dim]Run `claude-reviewer restack {pr.uuid}` to rebase them.[/dim]")


def _restack_upstream(git: GitOps, parent: PullRequest, child: PullRequest) -> str | None:
    """The commit to cut `child` at when rebasing it onto `parent`'s new tip -
    the parent tip it was cut from, so only the child's own commits replay.

    That's normally the child's recorded base_commit (its parent's tip at its
    last diff). If the child was re-diffed after its parent moved, base_commit
    is the new tip and not in the child's history, so fall back to git's
    reflog-based fork point.
    """
    if child.base_commit and git.is_ancestor(child.base_commit, child.head_ref):
        return child.base_commit
    return git.fork_point(parent.head_ref, child.head_ref)


def _original_ref(git: GitOps) -> str:
    """The branch checked out in the repo, or the commit for a detached HEAD -
    what to check out again after rebasing other branches."""
    try:
        return git.get_current_branch()
    except TypeError:
        return git.get_current_commit()


def _restack_above(
    git: GitOps, repo_path: str, pr: PullRequest
) -> tuple[list[PullRequest], list[PullRequest], bool]:
    """Rebase every stale PR stacked above `pr` onto its parent's current
    branch, top-down, re-diffing each one. Stops at the first PR it can't
    rebase. Leaves the last rebased branch checked out.

    Returns the restacked PRs, those of them whose diff changed (reset to
    pending), and whether it stopped on a failure.
    """
    restacked: list[PullRequest] = []
    reset: list[PullRequest] = []
    # Top-down, so each child is rebased onto a parent that's already been
    # restacked, and re-read from the db so it sees its parent's new tip.
    queue = [pr]
    while queue:
        parent = queue.pop(0)
        for child in db.get_child_prs(parent):
            if not _is_stale(git, parent, child):
                queue.append(child)
                continue

            upstream = _restack_upstream(git, parent, child)
            if upstream is None:
                console.print(
                    f"[red]Couldn't tell where PR #{child.uuid} ({child.head_ref}) was cut from "
                    f"{parent.head_ref}[/red]"
                )
                console.print(
                    f"[dim]Rebase it by hand (`git rebase --onto {parent.head_ref} "
                    f"<old {parent.head_ref} tip> {child.head_ref}`), then run "
                    f"`claude-reviewer update {child.uuid}`[/dim]"
                )
                return restacked, reset, True

            result = git.rebase_onto(parent.head_ref, upstream, child.head_ref)
            if not result["success"]:
                console.print(
                    f"[red]Rebasing PR #{child.uuid} ({child.head_ref}) onto {parent.head_ref} "
                    f"failed - it's been left as it was:[/red]\n{result['message']}"
                )
                console.print(
                    f"[dim]Resolve it by hand with `git rebase --onto {parent.head_ref} "
                    f"{upstream[:12]} {child.head_ref}`, then run "
                    f"`claude-reviewer restack {parent.uuid}` again[/dim]"
                )
                return restacked, reset, True

            if _rediff_keeping_review(child, git, repo_path):
                reset.append(child)
            restacked.append(child)
            console.print(
                f"[green]Restacked PR #{child.uuid} ({child.head_ref}) onto {parent.head_ref}[/green]"
            )
            refreshed = db.get_pr_by_uuid(child.uuid)
            assert refreshed is not None
            queue.append(refreshed)
    return restacked, reset, False


@main.command()
@click.argument("pr_id")
@click.option("--repo", "-r", default=None, help="Path to git repository")
def restack(pr_id: str, repo: str | None) -> None:
    """Rebase every PR stacked above PR_ID onto its parent's current branch.

    Run it after amending or rebasing a PR that others are stacked on. PR_ID
    itself doesn't move - to restack a whole stack, pass its bottom PR.
    """
    pr = db.get_pr_by_uuid(pr_id)
    if not pr:
        console.print(f"[red]Error: PR '{pr_id}' not found[/red]")
        sys.exit(1)

    repo_path = repo or pr.repo_path
    git = GitOps(repo_path)

    if git.has_uncommitted_changes():
        console.print("[red]Error: Repository has uncommitted changes[/red]")
        console.print("[dim]Please commit or stash changes before restacking[/dim]")
        sys.exit(1)

    original_ref = _original_ref(git)
    restacked, reset, failed = _restack_above(git, repo_path, pr)

    git.checkout(original_ref)

    if not restacked and not failed:
        console.print("[dim]Nothing to restack - every PR above this one is up to date[/dim]")
    for c in reset:
        console.print(
            f"[yellow]PR #{c.uuid}'s diff changed while restacking - status reset to pending[/yellow]"
        )
    if failed:
        sys.exit(1)


@main.command()
@click.argument("pr_id")
def show(pr_id: str) -> None:
    """Show detailed information about a PR."""
    pr = db.get_pr_by_uuid(pr_id)
    if not pr:
        console.print(f"[red]Error: PR '{pr_id}' not found[/red]")
        sys.exit(1)

    color = STATUS_COLORS.get(pr.status, "white")

    info = f"""[bold]Title:[/bold] {pr.title}
[bold]Status:[/bold] [{color}]{pr.status.value}[/{color}]
[bold]Repository:[/bold] {pr.repo_path}
[bold]Branch:[/bold] {pr.head_ref} -> {pr.base_ref}
[bold]Created:[/bold] {pr.created_at}
[bold]Updated:[/bold] {pr.updated_at}"""

    if pr.description:
        info += f"\n\n[bold]Description:[/bold]\n{pr.description}"

    console.print(Panel(info, title=f"PR #{pr.uuid}"))

    stack = db.get_stack(pr)
    if len(stack) > 1:
        _print_stack(pr, stack)

    # Show comments count
    comments_list = db.get_comments(pr_id)
    unresolved_count = len([c for c in comments_list if not c.resolved])
    if comments_list:
        console.print(
            f"\n[bold]Comments:[/bold] {len(comments_list)} ({unresolved_count} unresolved)"
        )

    # Show diff preview
    diff = db.get_latest_diff(pr_id)
    if diff:
        console.print("\n[bold]Diff preview:[/bold]")
        lines = diff.split("\n")[:20]
        preview = "\n".join(lines)
        if len(diff.split("\n")) > 20:
            preview += "\n... (truncated)"
        console.print(Syntax(preview, "diff", theme="monokai"))


def is_port_in_use(port: int) -> bool:
    """Check if a port is already in use."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(1)
        return s.connect_ex(("localhost", port)) == 0


def find_web_dir() -> Path | None:
    """Find the claude-reviewer web app directory for development.

    IMPORTANT: Does NOT check current working directory to avoid
    accidentally using a project's own docker-compose.yml.

    This is only used when --dev flag is passed or CLAUDE_REVIEWER_WEB_DIR is set.
    """
    # Check environment variable first
    if env_dir := os.environ.get("CLAUDE_REVIEWER_WEB_DIR"):
        path = Path(env_dir)
        if (path / "docker-compose.yml").exists():
            return path

    # Check relative to source file (for development installs)
    cli_dir = Path(__file__).parent.parent
    web_dir = cli_dir.parent
    if (web_dir / "docker-compose.yml").exists():
        # Verify it's actually the claude-reviewer compose file
        compose_content = (web_dir / "docker-compose.yml").read_text()
        if "claude-reviewer" in compose_content or "claude_reviewer" in compose_content:
            return web_dir

    # Check common install locations
    home = Path.home()
    common_paths = [
        home / ".claude-reviewer" / "web",
        home / "claude-reviewer",
        Path("/opt/claude-reviewer"),
    ]
    for path in common_paths:
        if (path / "docker-compose.yml").exists():
            return path

    return None


# Docker image to use
DOCKER_IMAGE = "bowles/claude-reviewer:latest"
# Container name for running the web UI
CONTAINER_NAME = "claude-reviewer-web"
# Unique project name to avoid conflicts with other docker-compose projects (for dev mode)
COMPOSE_PROJECT_NAME = "claude-reviewer"


def verify_docker_container(container_name: str) -> bool:
    """Check if a container is running."""
    result = subprocess.run(
        ["docker", "inspect", "-f", "{{.State.Running}}", container_name],
        capture_output=True,
        text=True,
    )
    return result.returncode == 0 and result.stdout.strip() == "true"


def is_docker_running() -> bool:
    """Check if Docker daemon is running."""
    result = subprocess.run(["docker", "info"], capture_output=True, text=True)
    return result.returncode == 0


def is_web_ui_running(port: int = 41729) -> bool:
    """Check if the web UI is running (either via Docker or locally)."""
    # Check if our Docker container is running
    if verify_docker_container(CONTAINER_NAME):
        return True
    # Check if port is in use (could be local dev server)
    return bool(is_port_in_use(port))


def get_local_server_pid_file(port: int) -> Path:
    """Path to the PID file tracking a locally-running (non-Docker) web server."""
    return Path.home() / ".claude-reviewer" / f"local-server-{port}.pid"


def run_local_server(port: int, web_dir: Path) -> None:
    """Run the web server locally using pnpm."""
    console.print(f"[bold]Starting local web server on port {port}...[/bold]")
    console.print(f"[dim]Working directory: {web_dir}[/dim]")

    # Check for node_modules
    if not (web_dir / "node_modules").exists():
        console.print("[yellow]Installing dependencies...[/yellow]")
        subprocess.run(["pnpm", "install", "--frozen-lockfile"], cwd=web_dir, check=True)

    # Build if needed (simple check for .next)
    if not (web_dir / ".next").exists():
        console.print("[yellow]Building application...[/yellow]")
        subprocess.run(["pnpm", "run", "build"], cwd=web_dir, check=True)

    env = os.environ.copy()
    env["PORT"] = str(port)

    console.print(f"[green]Starting server at http://localhost:{port}[/green]")

    pid_file = get_local_server_pid_file(port)
    pid_file.parent.mkdir(parents=True, exist_ok=True)

    # New session so the whole pnpm -> next-server tree shares one process
    # group, letting `stop` kill it as a unit even if this CLI process exits.
    process = subprocess.Popen(
        ["pnpm", "run", "start"], cwd=web_dir, env=env, start_new_session=True
    )
    pid_file.write_text(str(process.pid))
    try:
        process.wait()
    except KeyboardInterrupt:
        console.print("\n[yellow]Server stopped[/yellow]")
        process.terminate()
        process.wait()
    finally:
        pid_file.unlink(missing_ok=True)


def stop_local_server(port: int) -> bool:
    """Stop a locally-running (--local) web server, if any.

    Falls back to whatever process is listening on the port if the PID
    file is missing or stale, e.g. because the CLI process that started
    it was killed or exited without cleaning up.
    """
    pid_file = get_local_server_pid_file(port)
    pid: int | None = None

    if pid_file.exists():
        try:
            pid = int(pid_file.read_text().strip())
        except ValueError:
            pid = None

    if pid is None and is_port_in_use(port):
        result = subprocess.run(["lsof", "-ti", f"tcp:{port}"], capture_output=True, text=True)
        listening_pids = [int(p) for p in result.stdout.split() if p.strip()]
        pid = listening_pids[0] if listening_pids else None

    pid_file.unlink(missing_ok=True)

    if pid is None:
        return False

    try:
        os.killpg(os.getpgid(pid), signal.SIGTERM)
        return True
    except (ProcessLookupError, PermissionError):
        return False


@main.command()
@click.option("--port", "-p", default=41729, help="Port for web UI (default: 41729)")
@click.option("--detach/--no-detach", "-d", default=True, help="Run in background (Docker only)")
@click.option("--dev", is_flag=True, help="Use local docker-compose for development")
@click.option("--pull/--no-pull", default=True, help="Pull latest image before starting")
@click.option("--local", is_flag=True, help="Run locally using pnpm (requires source)")
@click.option(
    "--check",
    is_flag=True,
    help="Only report whether the web UI is reachable; don't start or stop anything",
)
def serve(port: int, detach: bool, dev: bool, pull: bool, local: bool, check: bool) -> None:
    """Start the web UI server.

    By default, pulls and runs the Docker image from Docker Hub.
    Use --local to run with pnpm start (requires source code).
    Use --dev for local development with docker-compose.
    Use --check to see whether it's already reachable, without starting anything —
    exits 0 if it's up, 1 if it's not.
    """
    if check:
        if is_web_ui_running(port):
            console.print(f"[green]Web UI is running on port {port}[/green]")
            sys.exit(0)
        console.print(f"[yellow]Web UI is not running on port {port}[/yellow]")
        sys.exit(1)

    # Check if port is already in use
    if is_port_in_use(port):
        console.print(f"[red]Error: Port {port} is already in use[/red]")
        console.print("[dim]Try a different port: claude-reviewer serve --port 3457[/dim]")
        sys.exit(1)

    # Handle local mode first
    if local:
        web_dir = find_web_dir()
        if not web_dir:
            console.print("[red]Error: Local mode requires claude-reviewer source[/red]")
            # Fallback check
            cwd = Path.cwd()
            if (cwd / "package.json").exists() and (cwd / "next.config.ts").exists():
                web_dir = cwd
            else:
                sys.exit(1)

        run_local_server(port, web_dir)
        return

    # Check if docker is available
    docker_check = subprocess.run(["docker", "info"], capture_output=True, text=True)
    if docker_check.returncode != 0:
        console.print("[yellow]Warning: Docker is not running or not installed[/yellow]")

        # Try finding web dir for fallback
        web_dir = find_web_dir()
        if web_dir and click.confirm("Do you want to run locally with pnpm instead?"):
            run_local_server(port, web_dir)
            return

        console.print(
            "[red]Error: Docker required. Install Docker or run from source with --local[/red]"
        )
        sys.exit(1)

    # Development mode: use docker-compose
    if dev or os.environ.get("CLAUDE_REVIEWER_WEB_DIR"):
        web_dir = find_web_dir()
        if not web_dir:
            console.print("[red]Error: Development mode requires claude-reviewer source[/red]")
            console.print("")
            console.print("[bold]Clone the repository:[/bold]")
            console.print("  [cyan]git clone https://github.com/bowlesb/claude-reviewer[/cyan]")
            console.print("  [cyan]cd claude-reviewer[/cyan]")
            console.print("  [cyan]pip install -e claude-reviewer-cli[/cyan]")
            sys.exit(1)

        compose_file = web_dir / "docker-compose.yml"
        console.print(f"[bold]Starting Claude Reviewer (dev mode) on port {port}...[/bold]")
        console.print(f"[dim]Using: {compose_file}[/dim]")

        cmd = ["docker", "compose", "-f", str(compose_file), "-p", COMPOSE_PROJECT_NAME]
        up_cmd = cmd + ["up", "--build"] if dev else cmd + ["up"]
        if detach:
            up_cmd.append("-d")

        env = os.environ.copy()
        env["PORT"] = str(port)

        result = subprocess.run(up_cmd, cwd=web_dir, env=env)

        if result.returncode == 0 and detach:
            console.print(
                Panel(
                    f"[green]Web UI started (dev mode)![/green]\n\n"
                    f"[bold]URL:[/bold] http://localhost:{port}\n\n"
                    f"[dim]Stop with: claude-reviewer stop[/dim]",
                    title="Claude Reviewer",
                )
            )
        elif result.returncode != 0:
            console.print("[red]Failed to start web UI[/red]")
            sys.exit(1)
        return

    # Production mode: pull and run from Docker Hub
    console.print(f"[bold]Starting Claude Reviewer web UI on port {port}...[/bold]")

    # Stop existing container if running
    subprocess.run(
        ["docker", "rm", "-f", CONTAINER_NAME],
        capture_output=True,
    )

    # Pull latest image
    if pull:
        console.print(f"[dim]Pulling {DOCKER_IMAGE}...[/dim]")
        pull_result = subprocess.run(
            ["docker", "pull", DOCKER_IMAGE],
            capture_output=True,
            text=True,
        )
        if pull_result.returncode != 0:
            console.print("[yellow]Warning: Could not pull latest image[/yellow]")
            console.print(f"[dim]{pull_result.stderr}[/dim]")

    # Ensure data directory exists
    data_dir = Path.home() / ".claude-reviewer"
    data_dir.mkdir(exist_ok=True)

    # Run the container as the host user to ensure proper file permissions
    # This fixes "attempt to write a readonly database" errors
    run_cmd = [
        "docker",
        "run",
        "--name",
        CONTAINER_NAME,
        "--user",
        f"{os.getuid()}:{os.getgid()}",
        "-p",
        f"{port}:3000",
        "-v",
        f"{data_dir}:/data",
        "-v",
        f"{Path.home()}:/host-home:ro",
        "-e",
        "DATABASE_PATH=/data/data.db",
        "-e",
        "DATABASE_DIR=/data",
    ]

    if detach:
        run_cmd.append("-d")

    run_cmd.append(DOCKER_IMAGE)

    run_result = subprocess.run(run_cmd, capture_output=True, text=True)

    if run_result.returncode == 0:
        # Verify it's actually running
        time.sleep(1)  # Give it a moment to potentially crash
        if verify_docker_container(CONTAINER_NAME):
            if detach:
                console.print(
                    Panel(
                        f"[green]Web UI started successfully![/green]\n\n"
                        f"[bold]URL:[/bold] http://localhost:{port}\n\n"
                        f"[dim]Stop with: claude-reviewer stop[/dim]",
                        title="Claude Reviewer",
                    )
                )
        else:
            # It crashed immediately
            console.print("[red]Error: Container started but exited immediately[/red]")
            logs = subprocess.run(
                ["docker", "logs", CONTAINER_NAME], capture_output=True, text=True
            )
            console.print(f"[dim]Logs:\n{logs.stderr}\n{logs.stdout}[/dim]")
            sys.exit(1)
    else:
        console.print("[red]Failed to start web UI[/red]")
        console.print(f"[dim]{run_result.stderr}[/dim]")
        sys.exit(1)


@main.command()
@click.option(
    "--port", "-p", default=41729, help="Port the local web server is running on (default: 41729)"
)
def stop(port: int) -> None:
    """Stop the web UI server.

    Stops claude-reviewer Docker containers as well as a locally-running
    (--local) server on the given port.
    """
    console.print("[bold]Stopping Claude Reviewer web UI...[/bold]")

    stopped = False

    # Try to stop the standalone container first (production mode)
    result = subprocess.run(
        ["docker", "rm", "-f", CONTAINER_NAME],
        capture_output=True,
        text=True,
    )
    if result.returncode == 0:
        stopped = True

    # Also try to stop docker-compose containers (dev mode)
    compose_result = subprocess.run(
        ["docker", "compose", "-p", COMPOSE_PROJECT_NAME, "down"],
        capture_output=True,
        text=True,
    )
    if compose_result.returncode == 0 and "Removed" in compose_result.stderr:
        stopped = True

    # Also stop a locally-running (--local) server, if any
    if stop_local_server(port):
        stopped = True

    if stopped:
        console.print("[green]Stopped[/green]")
    else:
        console.print("[yellow]No claude-reviewer web UI was running[/yellow]")


@main.command("open")
@click.argument("pr_id", required=False)
@click.option("--port", "-p", default=41729, help="Port for web UI (default: 41729)")
def open_ui(pr_id: str | None, port: int) -> None:
    """Open the web UI in your browser.

    Pass a PR id to jump straight to that PR's review page instead of the dashboard.
    Never starts the web UI itself — if it's not reachable, this reports that and
    tells you to run `serve` first.
    """
    if pr_id and not db.get_pr_by_uuid(pr_id):
        console.print(f"[red]Error: PR '{pr_id}' not found[/red]")
        sys.exit(1)

    if not is_web_ui_running(port):
        console.print(f"[yellow]Web UI is not running on port {port}[/yellow]")
        console.print("[dim]Start it with: claude-reviewer serve[/dim]")
        sys.exit(1)

    url = get_review_url(pr_id, port)
    console.print(f"[green]Opening {url}[/green]")
    webbrowser.open(url)


@main.command()
@click.argument("pr_id")
@click.argument("comment_uuid")
@click.argument("message")
@click.option(
    "--author",
    "-a",
    default="claude",
    help="Author: 'me' (default human), 'claude' (default agent, default value), or a registered author name",
)
def reply(pr_id: str, comment_uuid: str, message: str, author: str) -> None:
    """Reply to a comment explaining what was done to address it."""
    pr = db.get_pr_by_uuid(pr_id)
    if not pr:
        console.print(f"[red]Error: PR '{pr_id}' not found[/red]")
        sys.exit(1)

    comment = db.get_comment_by_uuid(comment_uuid)
    if not comment:
        console.print(f"[red]Error: Comment '{comment_uuid}' not found[/red]")
        sys.exit(1)

    try:
        reply_uuid = db.add_reply(comment_uuid, message, author)
        console.print(f"[green]Reply added to comment {comment_uuid}[/green]")
        console.print(f"[dim]Reply ID: {reply_uuid}[/dim]")
    except ValueError as e:
        console.print(f"[red]Error: {e}[/red]")
        sys.exit(1)


class _ThreadItem(NamedTuple):
    """A comment, or one of its replies, named by UUID on a PR."""

    comment: Comment
    reply: CommentReply | None

    @property
    def uuid(self) -> str:
        return self.reply.uuid if self.reply else self.comment.uuid

    @property
    def what(self) -> str:
        return "reply" if self.reply else "comment"

    @property
    def author(self) -> str | None:
        return self.reply.author if self.reply else self.comment.author

    @property
    def author_kind(self) -> str:
        return self.reply.author_kind if self.reply else self.comment.author_kind

    @property
    def source_url(self) -> str | None:
        return self.reply.source_url if self.reply else self.comment.source_url


def _find_thread_item(pr_id: str, item_uuid: str) -> _ThreadItem:
    """Look up a comment or reply UUID on a PR, exiting with an error if
    there's no such thing on it."""
    pr = db.get_pr_by_uuid(pr_id)
    if not pr:
        console.print(f"[red]Error: PR '{pr_id}' not found[/red]")
        sys.exit(1)
    reply = None
    comment = db.get_comment_by_uuid(item_uuid)
    if comment is None:
        reply = db.get_reply_by_uuid(item_uuid)
        comment = db.get_comment_by_id(reply.comment_id) if reply else None
    if comment is None or comment.pr_id != pr.id:
        console.print(f"[red]Error: No comment or reply '{item_uuid}' on PR {pr_id}[/red]")
        sys.exit(1)
    return _ThreadItem(comment, reply)


def _refuse_unless_agents_own(item: _ThreadItem, verb: str, force: bool) -> None:
    """Changing what someone else wrote takes --force: an agent may tidy up
    its own comments and replies, but the reviewer's words (or a GitHub
    user's, mirrored) are theirs."""
    if force:
        return
    if item.source_url:
        console.print(
            f"[red]Error: This {item.what} was mirrored from GitHub "
            f"({item.source_url}) - it's {item.author}'s, not yours to {verb}.[/red]"
        )
        sys.exit(1)
    if item.author_kind != "agent":
        console.print(
            f"[red]Error: This {item.what} was written by {item.author or 'the reviewer'}, "
            f"not an agent. Only {verb} it if they asked you to (--force).[/red]"
        )
        sys.exit(1)


@main.command()
@click.argument("pr_id")
@click.argument("item_uuid")
@click.argument("message")
@click.option(
    "--force",
    is_flag=True,
    help="Edit text a human or a GitHub user wrote - only when they asked you to",
)
def edit(pr_id: str, item_uuid: str, message: str, force: bool) -> None:
    """Rewrite a comment or reply you wrote.

    ITEM_UUID is a comment's or a reply's ID, as `comments` prints them. The
    web UI marks it edited, so the reviewer can tell it changed after they
    may have read it. Text a human or a GitHub user wrote is refused without
    --force.
    """
    item = _find_thread_item(pr_id, item_uuid)
    if item.source_url:
        # Even with --force: a re-run of `mirror` won't put GitHub's text
        # back (it's matched by URL), so the two would silently disagree.
        console.print(
            f"[red]Error: This {item.what} was mirrored from GitHub - edit it there "
            f"({item.source_url}), or `retract --force` it and re-run `mirror`.[/red]"
        )
        sys.exit(1)
    _refuse_unless_agents_own(item, "edit", force)
    if not message.strip():
        console.print("[red]Error: The new text is empty - use `retract` to remove it[/red]")
        sys.exit(1)
    if item.reply:
        db.update_reply_content(item.reply.uuid, message)
    else:
        db.update_comment_content(item.comment.uuid, message)
    console.print(f"[green]Edited {item.what} {item.uuid}[/green]")


@main.command()
@click.argument("pr_id")
@click.argument("item_uuid")
@click.option(
    "--force",
    is_flag=True,
    help="Remove what a human or a GitHub user wrote, or a thread they replied to - only when they asked you to",
)
def retract(pr_id: str, item_uuid: str, force: bool) -> None:
    """Delete a comment or reply you wrote.

    Retracting a comment removes its whole thread, so one that anyone but an
    agent replied to is refused without --force - as is text a human or a
    GitHub user wrote. A retracted mirrored item comes back on the next
    `mirror` run.
    """
    item = _find_thread_item(pr_id, item_uuid)
    _refuse_unless_agents_own(item, "retract", force)
    if item.reply:
        db.delete_reply(item.reply.uuid)
        console.print(f"[green]Retracted reply {item.uuid}[/green]")
        return
    others = [
        r for r in db.get_replies(item.comment.uuid) if r.author_kind != "agent" or r.source_url
    ]
    if others and not force:
        who = ", ".join(sorted({r.author for r in others}))
        console.print(
            f"[red]Error: {who} replied to this comment - retracting it would delete "
            "their replies too. Reply instead, or --force if they asked you to.[/red]"
        )
        sys.exit(1)
    db.delete_comment(item.comment.uuid)
    console.print(f"[green]Retracted comment {item.uuid} and its thread[/green]")


@main.command()
@click.argument("pr_id")
@click.argument("comment_uuid")
@click.option("--reopen", is_flag=True, help="Mark it unresolved again")
def resolve(pr_id: str, comment_uuid: str, reopen: bool) -> None:
    """Mark a comment thread resolved (or, with --reopen, unresolved).

    Resolving is normally the reviewer's call, once they've read your reply:
    do it yourself only when they've asked you to.
    """
    item = _find_thread_item(pr_id, comment_uuid)
    if item.reply:
        console.print(
            f"[red]Error: '{comment_uuid}' is a reply - resolve its comment "
            f"{item.comment.uuid}[/red]"
        )
        sys.exit(1)
    db.resolve_comment(item.comment.uuid, resolved=not reopen)
    state = "unresolved" if reopen else "resolved"
    console.print(f"[green]Marked comment {item.comment.uuid} {state}[/green]")


_LOCATION_RE = re.compile(r"^(?P<path>.+):(?P<start>\d+)(?:-(?P<end>\d+))?$")
_MODE_CHOICES = {
    "fix": CommentResolutionMode.FIX,
    "discuss": CommentResolutionMode.DISCUSS,
    "fix-if-agreed": CommentResolutionMode.FIX_IF_AGREED,
}


class _LineTarget(NamedTuple):
    file_path: str
    start: int
    end: int
    line_type: str
    commit_sha: str | None
    anchor: CommentAnchor


def _pr_commits(git: GitOps, pr: PullRequest) -> set[str]:
    return {c["sha"] for c in git.get_commits_between(pr.base_commit, pr.head_commit)}


def _resolve_pr_commit(git: GitOps, pr_commits: set[str], ref: str) -> str:
    sha = git.resolve_ref(ref)
    if sha not in pr_commits:
        console.print(f"[red]Error: '{ref}' is not one of this PR's commits[/red]")
        sys.exit(1)
    return sha


def _resolve_line_target(
    pr: PullRequest,
    git: GitOps,
    pr_commits: set[str],
    location: str,
    old: bool,
    commit_ref: str | None,
) -> _LineTarget:
    """Validate a `--line FILE:LINE[-END]` against the PR's diff (or one of
    its commits' diffs, with --commit) and capture the anchor a comment
    there needs. Exits with an error for anything a comment couldn't be
    shown on."""
    match = _LOCATION_RE.match(location)
    if not match:
        console.print(
            f"[red]Error: --line must be FILE:LINE or FILE:START-END, got '{location}'[/red]"
        )
        sys.exit(1)
    file_path = match["path"]
    start = int(match["start"])
    end = int(match["end"] or start)
    if start < 1 or end < start:
        console.print(f"[red]Error: Invalid line range in '{location}'[/red]")
        sys.exit(1)

    commit_sha = _resolve_pr_commit(git, pr_commits, commit_ref) if commit_ref else None
    line_type = "old" if old else "new"
    diff_range = (
        f"{commit_sha}^..{commit_sha}" if commit_sha else f"{pr.base_commit}...{pr.head_commit}"
    )
    # --no-renames lists a renamed file under both its old and new
    # path, so either side's path is found.
    changed = git.repo.git.diff("--no-renames", "--name-only", diff_range).splitlines()
    if file_path not in changed:
        console.print(f"[red]Error: {file_path} isn't changed in this diff[/red]")
        sys.exit(1)

    anchor_args = (pr.repo_path, commit_sha, pr.base_commit, pr.head_commit, line_type)
    anchor = capture_anchor(*anchor_args, file_path, start)
    if anchor is None or capture_anchor(*anchor_args, file_path, end) is None:
        console.print(
            f"[red]Error: {file_path} has no line {end if anchor else start} "
            f"on the {line_type} side[/red]"
        )
        sys.exit(1)

    return _LineTarget(file_path, start, end, line_type, commit_sha, anchor)


@main.command()
@click.argument("pr_id")
@click.argument("message")
@click.option(
    "--line",
    "-l",
    "location",
    help="Where to comment, as FILE:LINE or FILE:START-END (the format `comments` prints)",
)
@click.option("--old", is_flag=True, help="LINE is on the diff's old (deleted) side")
@click.option(
    "--commit",
    "-c",
    "commit_ref",
    help="Comment on this commit's own diff instead of the whole PR's",
)
@click.option(
    "--commit-message",
    "message_ref",
    help="Comment on this commit's message instead of a line",
)
@click.option(
    "--mode",
    type=click.Choice(list(_MODE_CHOICES)),
    default="fix",
    help="How the comment should be handled (default: fix)",
)
@click.option(
    "--author",
    "-a",
    default="claude",
    help="Author: 'claude' (default agent, default value), 'me' (default human), or a registered author name",
)
def comment(
    pr_id: str,
    message: str,
    location: str | None,
    old: bool,
    commit_ref: str | None,
    message_ref: str | None,
    mode: str,
    author: str,
) -> None:
    """Leave a review comment on a PR, shown as written by an agent.

    Give either --line (a line in the diff) or --commit-message (a commit's
    message).
    """
    pr = db.get_pr_by_uuid(pr_id)
    if not pr:
        console.print(f"[red]Error: PR '{pr_id}' not found[/red]")
        sys.exit(1)

    if bool(location) == bool(message_ref):
        console.print("[red]Error: Give exactly one of --line or --commit-message[/red]")
        sys.exit(1)
    if message_ref and (old or commit_ref):
        console.print("[red]Error: --old and --commit only apply to a --line comment[/red]")
        sys.exit(1)

    try:
        git = GitOps(pr.repo_path)
    except ValueError:
        console.print(f"[red]Error: Not a git repository: {pr.repo_path}[/red]")
        sys.exit(1)

    pr_commits = _pr_commits(git, pr)

    try:
        if message_ref:
            comment_uuid = db.add_comment(
                pr.uuid,
                "",
                0,
                message,
                end_line_number=0,
                commit_sha=_resolve_pr_commit(git, pr_commits, message_ref),
                target_type="commit_message",
                resolution_mode=_MODE_CHOICES[mode],
                author=author,
            )
            where = f"commit message of {message_ref}"
        else:
            assert location is not None
            target = _resolve_line_target(pr, git, pr_commits, location, old, commit_ref)
            comment_uuid = db.add_comment(
                pr.uuid,
                target.file_path,
                target.start,
                message,
                line_type=target.line_type,
                end_line_number=target.end,
                commit_sha=target.commit_sha,
                resolution_mode=_MODE_CHOICES[mode],
                anchor=target.anchor,
                author=author,
            )
            where = location
    except ValueError as e:
        console.print(f"[red]Error: {e}[/red]")
        sys.exit(1)

    console.print(f"[green]Comment added on {where}[/green]")
    console.print(f"[dim]Comment ID: {comment_uuid}[/dim]")


@main.command()
@click.argument("pr_id")
@click.argument("comment_uuid")
@click.option(
    "--line",
    "-l",
    "location",
    required=True,
    help="Where the comment belongs now, as FILE:LINE or FILE:START-END",
)
@click.option("--old", is_flag=True, help="LINE is on the diff's old (deleted) side")
@click.option(
    "--commit",
    "-c",
    "commit_ref",
    help="Anchor to this commit's own diff instead of the whole PR's",
)
def move(pr_id: str, comment_uuid: str, location: str, old: bool, commit_ref: str | None) -> None:
    """Move a line comment to where its code is now.

    For a comment `update` reported it couldn't re-anchor, once you've found
    where the code it was about went.
    """
    pr = db.get_pr_by_uuid(pr_id)
    if not pr:
        console.print(f"[red]Error: PR '{pr_id}' not found[/red]")
        sys.exit(1)

    existing = db.get_comment_by_uuid(comment_uuid)
    if not existing or existing.pr_id != pr.id:
        console.print(f"[red]Error: Comment '{comment_uuid}' not found on PR '{pr_id}'[/red]")
        sys.exit(1)
    if existing.target_type != "line":
        console.print("[red]Error: Only line comments can be moved[/red]")
        sys.exit(1)

    try:
        git = GitOps(pr.repo_path)
    except ValueError:
        console.print(f"[red]Error: Not a git repository: {pr.repo_path}[/red]")
        sys.exit(1)

    target = _resolve_line_target(pr, git, _pr_commits(git, pr), location, old, commit_ref)
    db.move_comment(
        comment_uuid,
        target.file_path,
        target.start,
        target.end,
        target.line_type,
        target.commit_sha,
        target.anchor,
    )
    console.print(f"[green]Comment {comment_uuid} moved to {location}[/green]")


def _place_mirrored_line(
    pr: PullRequest, changed: set[str], item: MirrorItem
) -> CommentAnchor | None:
    """The anchor for a mirrored line comment on this PR's whole diff, or
    None if it can't be placed there: GitHub marks it outdated, the file
    isn't in this diff, or the line isn't in the file."""
    assert item.path is not None and item.start_line is not None and item.end_line is not None
    if item.outdated or item.path not in changed:
        return None
    anchor_args = (pr.repo_path, None, pr.base_commit, pr.head_commit, item.line_type)
    anchor = capture_anchor(*anchor_args, item.path, item.start_line)
    if anchor is None or capture_anchor(*anchor_args, item.path, item.end_line) is None:
        return None
    return anchor


@main.command()
@click.argument("pr_id")
@click.argument("source", type=click.File("r"), default="-")
@click.option(
    "--mode",
    type=click.Choice(list(_MODE_CHOICES)),
    default="fix",
    help="How mirrored comments should be handled (default: fix)",
)
@click.option("--dry-run", is_flag=True, help="Show what would be mirrored without writing it")
@click.option(
    "--format", "-f", "output_format", type=click.Choice(["text", "json"]), default="text"
)
def mirror(pr_id: str, source: Any, mode: str, dry_run: bool, output_format: str) -> None:
    """Copy comments from a GitHub PR into a local PR.

    Reads GitHub REST API JSON from SOURCE (default: stdin) - review comments,
    reviews and/or conversation comments, any mix, as `gh api --paginate`
    prints them:

    \b
      { gh api --paginate repos/O/R/pulls/N/comments
        gh api --paginate repos/O/R/pulls/N/reviews
        gh api --paginate repos/O/R/issues/N/comments
      } | claude-reviewer mirror <pr-id>

    Safe to re-run: anything already mirrored (matched by its GitHub URL) is
    skipped, so only new comments and replies are added. Authors are
    registered as "github:<login>" (kind agent for a GitHub bot). A line
    comment that doesn't fit this PR's diff - outdated on GitHub, or the
    local branch differs - is kept, marked orphaned. Resolved state isn't
    mirrored; GitHub's REST API doesn't expose it.
    """
    pr = db.get_pr_by_uuid(pr_id)
    if not pr:
        console.print(f"[red]Error: PR '{pr_id}' not found[/red]")
        sys.exit(1)

    try:
        items, skipped = plan_mirror(parse_payload(source.read()))
    except (ValueError, KeyError) as e:
        console.print(f"[red]Error: Couldn't read GitHub JSON: {e}[/red]")
        sys.exit(1)

    try:
        git = GitOps(pr.repo_path)
    except ValueError:
        console.print(f"[red]Error: Not a git repository: {pr.repo_path}[/red]")
        sys.exit(1)
    changed = set(
        git.repo.git.diff(
            "--no-renames", "--name-only", f"{pr.base_commit}...{pr.head_commit}"
        ).splitlines()
    )

    # source_url -> local comment uuid, for what's already here and for what
    # this run adds; and GitHub id -> source_url, to find a reply's thread.
    mirrored = db.get_mirrored_source_urls(pr.uuid)
    url_by_id = {item.source_id: item.source_url for item in items}
    added: list[dict[str, Any]] = []
    already = 0

    for item in items:
        if item.source_url in mirrored:
            already += 1
            continue
        if not dry_run:
            db.ensure_author(item.author_kind, item.author)

        entry: dict[str, Any] = {"type": item.kind, "author": item.author, "orphaned": False}
        if item.kind == "reply":
            assert item.in_reply_to is not None
            thread = mirrored.get(url_by_id.get(item.in_reply_to, ""))
            if not thread:
                skipped.append(Skipped(item.source_url, "its thread's first comment wasn't given"))
                continue
            entry["comment_uuid"] = thread
            if not dry_run:
                entry["reply_uuid"] = db.add_reply(
                    thread, item.body, item.author, source_url=item.source_url
                )
            mirrored[item.source_url] = thread
        else:
            comment_uuid = "(dry run)"
            if item.kind == "line":
                assert item.path is not None and item.start_line is not None
                anchor = _place_mirrored_line(pr, changed, item)
                entry["orphaned"] = anchor is None
                entry["location"] = f"{item.path}:{item.start_line}" + (
                    f"-{item.end_line}" if item.end_line != item.start_line else ""
                )
                if not dry_run:
                    comment_uuid = db.add_comment(
                        pr.uuid,
                        item.path,
                        item.start_line,
                        item.body,
                        line_type=item.line_type,
                        end_line_number=item.end_line,
                        resolution_mode=_MODE_CHOICES[mode],
                        anchor=anchor,
                        author=item.author,
                        source_url=item.source_url,
                        status=(
                            CommentRelocationStatus.ORPHANED
                            if anchor is None
                            else CommentRelocationStatus.ACTIVE
                        ),
                    )
            elif not dry_run:
                comment_uuid = db.add_comment(
                    pr.uuid,
                    "",
                    0,
                    item.body,
                    end_line_number=0,
                    target_type="review_summary",
                    resolution_mode=_MODE_CHOICES[mode],
                    review_action=item.review_action,
                    author=item.author,
                    source_url=item.source_url,
                )
            entry["comment_uuid"] = comment_uuid
            mirrored[item.source_url] = comment_uuid
        entry["source_url"] = item.source_url
        added.append(entry)

    if output_format == "json":
        print(
            json.dumps(
                {
                    "dry_run": dry_run,
                    "added": added,
                    "already_mirrored": already,
                    "skipped": [{"source_url": s.source_url, "reason": s.reason} for s in skipped],
                },
                indent=2,
            )
        )
        return

    verb = "Would mirror" if dry_run else "Mirrored"
    console.print(
        f"[green]{verb} {len(added)} comment(s)[/green]"
        f"[dim], {already} already mirrored, {len(skipped)} skipped[/dim]"
    )
    for entry in added:
        where = entry.get("location") or (
            f"reply on {entry['comment_uuid']}" if entry["type"] == "reply" else "PR conversation"
        )
        orphan_note = " [yellow]\\[orphaned][/yellow]" if entry["orphaned"] else ""
        console.print(f"  {where}{orphan_note} [dim]· {entry['author']}[/dim]", highlight=False)
    for skip in skipped:
        console.print(
            f"  [yellow]skipped[/yellow] {skip.source_url}: {skip.reason}", highlight=False
        )


@main.group()
def authors() -> None:
    """Manage registered reviewer/agent identities."""


@authors.command("list")
def authors_list() -> None:
    """List all registered authors."""
    all_authors = db.list_authors()
    default_human = db.get_default_human_author()
    default_agent = db.get_default_agent_author()

    table = Table(title="Authors")
    table.add_column("Kind", style="cyan")
    table.add_column("Name", style="white")
    table.add_column("Email", style="dim")
    table.add_column("Default", style="bold")

    for author_row in all_authors:
        is_default = (
            author_row.id == default_human.id
            if author_row.kind == "human"
            else author_row.id == default_agent.id
        )
        table.add_row(
            author_row.kind,
            author_row.name,
            author_row.email or "-",
            "[green]yes[/green]" if is_default else "",
        )

    console.print(table)


@authors.command("add")
@click.argument("name")
@click.option("--kind", type=click.Choice(["human", "agent"]), required=True, help="Author kind")
@click.option("--email", default=None, help="Optional email")
def authors_add(name: str, kind: str, email: str | None) -> None:
    """Register a new author."""
    try:
        author_row = db.create_author(kind, name, email)
        console.print(f"[green]Registered {author_row.kind} author '{author_row.name}'[/green]")
    except ValueError as e:
        console.print(f"[red]Error: {e}[/red]")
        sys.exit(1)


@authors.command("edit")
@click.argument("name")
@click.option("--name", "new_name", default=None, help="New name")
@click.option("--email", default=None, help="New email")
def authors_edit(name: str, new_name: str | None, email: str | None) -> None:
    """Edit an existing author's name/email."""
    author_row = db.get_author_by_name(name)
    if not author_row:
        console.print(f"[red]Error: Unknown author '{name}'[/red]")
        sys.exit(1)

    try:
        updated = db.update_author(author_row.id, name=new_name, email=email)
        console.print(f"[green]Updated author '{updated.name}'[/green]")
    except ValueError as e:
        console.print(f"[red]Error: {e}[/red]")
        sys.exit(1)


@authors.command("remove")
@click.argument("name")
def authors_remove(name: str) -> None:
    """Remove an author (refuses if referenced or the current default)."""
    author_row = db.get_author_by_name(name)
    if not author_row:
        console.print(f"[red]Error: Unknown author '{name}'[/red]")
        sys.exit(1)

    try:
        db.delete_author(author_row.id)
        console.print(f"[green]Removed author '{author_row.name}'[/green]")
    except ValueError as e:
        console.print(f"[red]Error: {e}[/red]")
        sys.exit(1)


@authors.command("set-default")
@click.argument("name")
def authors_set_default(name: str) -> None:
    """Make an author the default for its kind."""
    author_row = db.get_author_by_name(name)
    if not author_row:
        console.print(f"[red]Error: Unknown author '{name}'[/red]")
        sys.exit(1)

    db.set_default_author(author_row.id)
    console.print(f"[green]'{author_row.name}' is now the default {author_row.kind}[/green]")


@main.command()
@click.argument("pr_id")
@click.option(
    "--until",
    "-u",
    type=click.Choice(["approved", "changes_requested", "feedback_given", "pending", "any_change"]),
    default="feedback_given",
    help="Wait until this status (default: feedback_given = approved or changes_requested)",
)
@click.option("--interval", "-i", default=2, help="Polling interval in seconds (default: 2)")
@click.option("--timeout", "-t", default=0, help="Timeout in seconds (0 = no timeout)")
def watch(pr_id: str, until: str, interval: int, timeout: int) -> None:
    """Watch a PR and wait for status changes.

    Useful for waiting after creating a PR to see reviewer feedback.
    Uses a spinner animation while waiting.

    The default --until feedback_given waits for either approval or changes_requested.
    """
    from rich.live import Live
    from rich.spinner import Spinner
    from rich.text import Text

    pr = db.get_pr_by_uuid(pr_id)
    if not pr:
        console.print(f"[red]Error: PR '{pr_id}' not found[/red]")
        sys.exit(1)

    initial_status = pr.status.value
    initial_updated = pr.updated_at

    console.print(f"[bold]Watching PR #{pr_id}[/bold]")
    console.print(f"Current status: [yellow]{initial_status}[/yellow]")
    console.print(f"Waiting for: [cyan]{until}[/cyan]")
    console.print(f"[dim]Polling every {interval}s... (Ctrl+C to stop)[/dim]\n")

    start_time = time.time()

    def make_spinner_text(elapsed: int) -> Text:
        text = Text()
        text.append("⏳ Watching... ", style="cyan")
        text.append(f"{elapsed}s", style="dim")
        return text

    try:
        with Live(Spinner("dots", text=make_spinner_text(0)), refresh_per_second=10) as live:
            while True:
                time.sleep(interval)

                # Check timeout
                elapsed = int(time.time() - start_time)
                if timeout > 0 and elapsed > timeout:
                    live.stop()
                    console.print("[yellow]Timeout reached[/yellow]")
                    sys.exit(1)

                # Update spinner
                live.update(Spinner("dots", text=make_spinner_text(elapsed)))

                # Refresh PR data
                pr = db.get_pr_by_uuid(pr_id)
                if not pr:
                    live.stop()
                    console.print("[red]PR no longer exists[/red]")
                    sys.exit(1)

                current_status = pr.status.value

                # Check for any change
                if until == "any_change":
                    if current_status != initial_status or pr.updated_at != initial_updated:
                        live.stop()
                        console.print("[green]✓ Change detected![/green]")
                        console.print(f"Status: [bold]{current_status}[/bold]")

                        # Show new comments if any
                        comments_list = db.get_comments(pr_id, unresolved_only=True)
                        if comments_list:
                            console.print(
                                f"\n[bold]Unresolved comments ({len(comments_list)}):[/bold]\n"
                            )
                            for c in comments_list:
                                print_comment(c)
                                console.print()
                        sys.exit(0)
                elif until == "feedback_given":
                    # Wait for either approved or changes_requested
                    if current_status in ("approved", "changes_requested"):
                        live.stop()
                        if current_status == "approved":
                            console.print("[#3fb950]✓ PR approved![/#3fb950]")
                        else:
                            console.print("[#f85149]✓ Changes requested[/#f85149]")
                            # Show the comments
                            comments_list = db.get_comments(pr_id, unresolved_only=True)
                            if comments_list:
                                console.print("\n[bold]Review comments:[/bold]\n")
                                for c in comments_list:
                                    print_comment(c)
                                    console.print()
                        sys.exit(0)
                else:
                    # Check for specific status
                    if current_status == until:
                        live.stop()
                        # GitHub-style status colors
                        status_colors = {
                            "approved": "#3fb950",
                            "changes_requested": "#f85149",
                            "pending": "#d29922",
                        }
                        color = status_colors.get(until, "white")
                        console.print(f"[{color}]✓ PR is now {until}![/{color}]")

                        if until == "changes_requested":
                            # Show the comments
                            comments_list = db.get_comments(pr_id, unresolved_only=True)
                            if comments_list:
                                console.print("\n[bold]Review comments:[/bold]\n")
                                for c in comments_list:
                                    print_comment(c)
                                    console.print()
                        sys.exit(0)

    except KeyboardInterrupt:
        console.print("\n[yellow]Stopped watching[/yellow]")
        sys.exit(0)


def get_file_context(
    repo_path: str, file_path: str, line_number: int, context_lines: int = 10
) -> str:
    """Get file content around a specific line."""
    full_path = Path(repo_path) / file_path
    if not full_path.exists():
        return f"[File {file_path} not found]"

    try:
        with open(full_path, encoding="utf-8") as f:
            lines = f.readlines()

        start = max(0, line_number - context_lines - 1)
        end = min(len(lines), line_number + context_lines)

        context_lines_list = []
        for i in range(start, end):
            prefix = ">>> " if i == line_number - 1 else "    "
            context_lines_list.append(f"{prefix}{i + 1:4d} | {lines[i].rstrip()}")

        return "\n".join(context_lines_list)
    except Exception as e:
        return f"[Error reading file: {e}]"


def get_diff_line_context(
    diff_content: str, file_path: str, line_number: int, line_type: str, context_lines: int = 10
) -> str | None:
    """Get diff content around a specific old-side or new-side line.

    Unlike get_file_context, this reads the line from the PR's stored diff rather
    than the working tree, since an old-side line number is only meaningful
    relative to the diff it was anchored against (the line may no longer exist,
    or may exist at a different line number, in the current working tree).

    Returns None if the file or line can't be located in the diff.
    """
    for file_section in re.split(r"^diff --git ", diff_content, flags=re.MULTILINE)[1:]:
        section_lines = file_section.splitlines()
        header_match = re.match(r"a/(.*?) b/(.*)", section_lines[0])
        if not header_match or header_match.group(2) != file_path:
            continue

        old_ln = new_ln = 0
        in_hunk = False
        rows: list[tuple[int | None, int | None, str]] = []
        for line in section_lines[1:]:
            hunk_match = re.match(r"@@ -(\d+)(?:,\d+)? \+(\d+)", line)
            if hunk_match:
                old_ln = int(hunk_match.group(1)) - 1
                new_ln = int(hunk_match.group(2)) - 1
                in_hunk = True
                continue
            # Git's extended header (index, mode, rename, ---/+++ lines) sits
            # above the first hunk. Inside a hunk every row is content, even
            # one that reads "+++ ..." or "new file mode ...".
            if not in_hunk or line.startswith("\\"):
                continue
            if line.startswith("+"):
                new_ln += 1
                rows.append((None, new_ln, line))
            elif line.startswith("-"):
                old_ln += 1
                rows.append((old_ln, None, line))
            else:
                old_ln += 1
                new_ln += 1
                rows.append((old_ln, new_ln, line))

        target_idx = None
        for i, (o, n, _line) in enumerate(rows):
            if line_type == "old" and o == line_number and n is None:
                target_idx = i
                break
            if line_type != "old" and n == line_number:
                target_idx = i
                break

        if target_idx is None:
            return None

        start = max(0, target_idx - context_lines)
        end = min(len(rows), target_idx + context_lines + 1)
        context_lines_list = []
        for i in range(start, end):
            o, n, line = rows[i]
            prefix = ">>> " if i == target_idx else "    "
            old_col = f"{o:4d}" if o is not None else "    "
            new_col = f"{n:4d}" if n is not None else "    "
            context_lines_list.append(f"{prefix}{old_col} {new_col} | {line}")

        return "\n".join(context_lines_list)

    return None


def call_claude(prompt: str, allow_edits: bool = False, cwd: str | None = None) -> str:
    """Call Claude CLI with a prompt and return the response.

    Args:
        prompt: The prompt to send to Claude
        allow_edits: If True, allows Claude to edit files without permission prompts
        cwd: Working directory to run Claude in (important for file edits)
    """
    try:
        cmd = ["claude", "-p"]
        if allow_edits:
            cmd.insert(1, "--dangerously-skip-permissions")

        result = subprocess.run(
            cmd,
            input=prompt,
            capture_output=True,
            text=True,
            timeout=300 if allow_edits else 120,
            cwd=cwd,
        )
        if result.returncode != 0:
            return f"[Error calling Claude: {result.stderr}]"
        return result.stdout.strip()
    except subprocess.TimeoutExpired:
        return "[Error: Claude response timed out]"
    except FileNotFoundError:
        return "[Error: Claude CLI not found. Make sure 'claude' is installed and in PATH]"
    except Exception as e:
        return f"[Error calling Claude: {e}]"


@main.command("watch-all")
@click.option("--repo", "-r", default=".", help="Path to git repository")
@click.option("--interval", "-i", default=3, help="Polling interval in seconds (default: 3)")
@click.option("--once", is_flag=True, help="Run once and exit (don't poll)")
@click.option(
    "--fix",
    is_flag=True,
    help="Allow Claude to edit files to fix issues (uses --dangerously-skip-permissions)",
)
def watch_all(repo: str, interval: int, once: bool, fix: bool) -> None:
    """Watch for ALL unanswered comments and conversations, respond with Claude.

    This unified watch command monitors:
    - PR inline comments (on any PR in the repo)
    - Browse/Explore conversations (repo-level discussions)

    Enables an async workflow where you can leave comments anywhere in the UI
    and Claude will respond to them.

    Use --fix to allow Claude to actually edit files to address feedback.
    """
    from rich.live import Live
    from rich.spinner import Spinner
    from rich.text import Text

    # Normalize path
    repo_path = str(Path(repo).resolve())
    repo_path_slash = repo_path + "/" if not repo_path.endswith("/") else repo_path

    console.print(f"[bold]Watching ALL conversations in {repo_path}[/bold]")
    console.print("[dim]Monitoring: PR comments + Browse conversations[/dim]")
    if fix:
        console.print("[yellow]Fix mode enabled: Claude can edit files[/yellow]")
    if not once:
        console.print(f"[dim]Polling every {interval}s... (Ctrl+C to stop)[/dim]\n")

    def make_spinner_text(pr_count: int, conv_count: int, elapsed: int) -> Text:
        text = Text()
        text.append("👀 Watching... ", style="cyan")
        text.append(f"(PRs: {pr_count}, Convos: {conv_count}) ", style="green")
        text.append(f"{elapsed}s", style="dim")
        return text

    pr_responded = 0
    conv_responded = 0
    start_time = time.time()

    def get_unanswered_browse() -> list[tuple[RepoConversation, list[RepoConversationMessage]]]:
        """Get unanswered browse conversations, trying both path formats."""
        unanswered = db.get_unanswered_conversations(repo_path)
        if not unanswered:
            unanswered = db.get_unanswered_conversations(repo_path_slash)
        return unanswered

    def get_unanswered_prs() -> list[tuple[PullRequest, Comment, list[CommentReply]]]:
        """Get unanswered PR comments."""
        return db.get_unanswered_pr_comments(repo_path)

    try:
        if once:
            # Run once without spinner
            browse_unanswered = get_unanswered_browse()
            pr_unanswered = get_unanswered_prs()

            total = len(browse_unanswered) + len(pr_unanswered)
            if total == 0:
                console.print("[dim]No unanswered comments or conversations found[/dim]")
                return

            console.print(
                f"[bold]Found {len(pr_unanswered)} PR comment(s), {len(browse_unanswered)} conversation(s)[/bold]\n"
            )

            # Handle PR comments
            for pr, comment, replies in pr_unanswered:
                respond_to_pr_comment(repo_path, pr, comment, replies, allow_edits=fix)
                pr_responded += 1

            # Handle browse conversations
            for conv, messages in browse_unanswered:
                respond_to_conversation(repo_path, conv, messages, allow_edits=fix)
                conv_responded += 1

            console.print(
                f"\n[green]✓ Responded to {pr_responded} PR comment(s), {conv_responded} conversation(s)[/green]"
            )
        else:
            with Live(
                Spinner("dots", text=make_spinner_text(0, 0, 0)), refresh_per_second=4
            ) as live:
                while True:
                    elapsed = int(time.time() - start_time)
                    live.update(
                        Spinner(
                            "dots", text=make_spinner_text(pr_responded, conv_responded, elapsed)
                        )
                    )

                    # Check PR comments
                    pr_unanswered = get_unanswered_prs()
                    for pr, comment, replies in pr_unanswered:
                        live.stop()
                        respond_to_pr_comment(repo_path, pr, comment, replies, allow_edits=fix)
                        pr_responded += 1
                        live.start()

                    # Check browse conversations
                    browse_unanswered = get_unanswered_browse()
                    for conv, messages in browse_unanswered:
                        live.stop()
                        respond_to_conversation(repo_path, conv, messages, allow_edits=fix)
                        conv_responded += 1
                        live.start()

                    time.sleep(interval)

    except KeyboardInterrupt:
        console.print(
            f"\n[yellow]Stopped. Responded to {pr_responded} PR comment(s), {conv_responded} conversation(s)[/yellow]"
        )
        sys.exit(0)


# Keep old command as alias for backwards compatibility
@main.command("watch-conversations")
@click.option("--repo", "-r", default=".", help="Path to git repository")
@click.option("--interval", "-i", default=5, help="Polling interval in seconds (default: 5)")
@click.option("--once", is_flag=True, help="Run once and exit (don't poll)")
@click.option("--fix", is_flag=True, help="Allow Claude to edit files to fix issues")
@click.pass_context
def watch_conversations(
    ctx: click.Context, repo: str, interval: int, once: bool, fix: bool
) -> None:
    """[Deprecated] Use 'watch-all' instead. Watches browse conversations only."""
    console.print(
        "[yellow]Note: 'watch-conversations' is deprecated. Use 'watch-all' for unified watching.[/yellow]\n"
    )
    ctx.invoke(watch_all, repo=repo, interval=interval, once=once, fix=fix)


def respond_to_conversation(
    repo_path: str,
    conv: RepoConversation,
    messages: list[RepoConversationMessage],
    allow_edits: bool = False,
) -> None:
    """Generate and post Claude's response to a conversation."""
    console.print(
        f"\n[cyan]Responding to conversation in {conv.file_path}:{conv.line_number}[/cyan]"
    )

    # Get file context
    line_number = conv.current_line_number or conv.line_number
    file_context = get_file_context(repo_path, conv.file_path, line_number)

    # Build conversation history
    conv_history = "\n".join([f"[{msg.author}]: {msg.content}" for msg in messages])

    # Build prompt - different based on whether edits are allowed
    if allow_edits:
        prompt = f"""You are Claude, an AI assistant helping with code review and discussion.

A user has started a conversation about a specific line of code. You have permission to edit files to address their feedback.

REPOSITORY: {repo_path}
FILE: {conv.file_path}
LINE: {line_number}

CODE CONTEXT (the >>> marks the line being discussed):
{file_context}

CONVERSATION SO FAR:
{conv_history}

Please respond to the user's latest message. If they're requesting a change or fix:
1. Make the necessary edits to the file
2. Briefly explain what you changed

If they're just asking a question, answer it. Be concise."""
    else:
        prompt = f"""You are Claude, an AI assistant helping with code review and discussion.

A user has started a conversation about a specific line of code. Please provide a helpful response.

FILE: {conv.file_path}
LINE: {line_number}

CODE CONTEXT (the >>> marks the line being discussed):
{file_context}

CONVERSATION SO FAR:
{conv_history}

Please respond to the user's latest message. Be concise but helpful. If they're asking about the code, explain what it does. If they're suggesting a change, discuss the pros and cons. If they have a question, answer it.

Your response (just the message content, no prefixes):"""

    console.print("[dim]Generating response...[/dim]")
    response = call_claude(prompt, allow_edits=allow_edits, cwd=repo_path)

    if response.startswith("[Error"):
        console.print(f"[red]{response}[/red]")
        return

    # Post the response
    try:
        db.add_repo_conversation_message(conv.uuid, response, author="claude")
        console.print("[green]✓ Posted response[/green]")
        console.print(Panel(response, title="Claude's response", border_style="green"))
    except Exception as e:
        console.print(f"[red]Error posting response: {e}[/red]")

    # If edits were allowed, commit any changes and try to update any matching PR
    if allow_edits:
        try:
            git = GitOps(repo_path)
            if git.has_uncommitted_changes():
                # Commit the changes
                commit_msg = f"Address feedback: {conv.file_path}:{line_number}\n\nCo-Authored-By: Claude <noreply@anthropic.com>"
                commit_result = git.commit_all(commit_msg)
                if commit_result["success"]:
                    console.print(f"[green]✓ {commit_result['message']}[/green]")

                    # Try to find and update any PR on the current branch
                    current_branch = git.get_current_branch()
                    prs = db.list_prs(repo_path=repo_path)
                    matching_pr = next(
                        (
                            p
                            for p in prs
                            if p.head_ref == current_branch
                            and p.status.value not in ("merged", "closed")
                        ),
                        None,
                    )
                    if matching_pr:
                        result, _ = _rediff_pr(matching_pr, git, repo_path)
                        console.print(
                            f"[green]✓ Updated PR #{matching_pr.uuid} diff (revision {result.revision})[/green]"
                        )
                else:
                    console.print("[yellow]No changes to commit[/yellow]")
        except Exception as e:
            console.print(f"[yellow]Warning: Could not commit changes: {e}[/yellow]")


def respond_to_pr_comment(
    repo_path: str,
    pr: PullRequest,
    comment: Comment,
    replies: list[CommentReply],
    allow_edits: bool = False,
) -> None:
    """Generate and post Claude's response to a PR comment."""
    console.print(
        f"\n[cyan]Responding to PR #{pr.uuid} comment in {comment.file_path}:{comment.line_number}[/cyan]"
    )

    # Get file context. Old-side comments anchor to a line number in the diff's
    # "before" tree, which may no longer exist (or exist at a different line) in
    # the current working tree, so look it up in the stored diff instead.
    if comment.line_type == "old":
        diff_content = db.get_latest_diff(pr.uuid)
        file_context = diff_content and get_diff_line_context(
            diff_content, comment.file_path, comment.line_number, comment.line_type
        )
        if not file_context:
            file_context = (
                f"[Could not locate removed line {comment.line_number} of "
                f"{comment.file_path} in the stored diff]"
            )
    else:
        file_context = get_file_context(repo_path, comment.file_path, comment.line_number)

    # Build conversation history
    conv_parts = [f"[reviewer]: {comment.content}"]
    for reply in replies:
        conv_parts.append(f"[{reply.author}]: {reply.content}")
    conv_history = "\n".join(conv_parts)

    # Build prompt - different based on whether edits are allowed
    if allow_edits:
        prompt = f"""You are Claude, an AI assistant responding to code review comments on a PR. You have permission to edit files to address feedback.

REPOSITORY: {repo_path}
PR: {pr.title}
FILE: {comment.file_path}
LINE: {comment.line_number}

CODE CONTEXT (the >>> marks the line being discussed):
{file_context}

REVIEW CONVERSATION:
{conv_history}

Please address the reviewer's feedback:
1. If the feedback requests a code change, make the edit to the file
2. Briefly explain what you changed (or why you disagree, if applicable)

Be concise."""
    else:
        prompt = f"""You are Claude, an AI assistant responding to code review comments on a PR.

PR: {pr.title}
FILE: {comment.file_path}
LINE: {comment.line_number}

CODE CONTEXT (the >>> marks the line being discussed):
{file_context}

REVIEW CONVERSATION:
{conv_history}

Please respond to the latest comment. Be concise but helpful. If it's feedback about the code:
- Acknowledge the feedback
- Explain what you'll do to address it (or why you disagree, if applicable)
- If you've already made changes, briefly describe what was done

Your response (just the message content, no prefixes):"""

    console.print("[dim]Generating response...[/dim]")
    response = call_claude(prompt, allow_edits=allow_edits, cwd=repo_path)

    if response.startswith("[Error"):
        console.print(f"[red]{response}[/red]")
        return

    # Post the reply
    try:
        db.add_reply(comment.uuid, response, author="claude")
        console.print("[green]✓ Posted reply to PR comment[/green]")
        console.print(Panel(response, title="Claude's response", border_style="green"))
    except Exception as e:
        console.print(f"[red]Error posting reply: {e}[/red]")

    # If edits were allowed, commit any changes and update the PR
    if allow_edits:
        try:
            git = GitOps(repo_path)
            if git.has_uncommitted_changes():
                # Commit the changes
                commit_msg = f"Address review feedback: {comment.file_path}:{comment.line_number}\n\nCo-Authored-By: Claude <noreply@anthropic.com>"
                commit_result = git.commit_all(commit_msg)
                if commit_result["success"]:
                    console.print(f"[green]✓ {commit_result['message']}[/green]")

                    # Update the PR diff
                    result, _ = _rediff_pr(pr, git, repo_path)
                    console.print(f"[green]✓ Updated PR diff (revision {result.revision})[/green]")
                else:
                    console.print("[yellow]No changes to commit[/yellow]")
        except Exception as e:
            console.print(f"[yellow]Warning: Could not commit changes: {e}[/yellow]")


# Claude Code skills bundled with this install, e.g. skills/claude-reviewer/SKILL.md
SKILLS_DIR = Path(__file__).parent / "skills"


def _available_skills() -> list[str]:
    """Names of the skills bundled with this install of the CLI."""
    if not SKILLS_DIR.is_dir():
        return []
    return sorted(p.name for p in SKILLS_DIR.iterdir() if (p / "SKILL.md").exists())


def _skill_frontmatter(skill_dir: Path) -> dict[str, str]:
    """Parse the (flat, single-line-values) YAML frontmatter of a SKILL.md file."""
    text = (skill_dir / "SKILL.md").read_text()
    if not text.startswith("---"):
        return {}
    _, frontmatter, _ = text.split("---", 2)
    result = {}
    for line in frontmatter.splitlines():
        if ":" in line:
            key, _, value = line.partition(":")
            result[key.strip()] = value.strip()
    return result


@main.group()
def skills() -> None:
    """Manage the Claude Code skills that teach Claude the claude-reviewer workflow."""


@skills.command("list")
def skills_list() -> None:
    """List the Claude Code skills bundled with this claude-reviewer install."""
    available = _available_skills()
    if not available:
        console.print("[dim]No bundled skills found[/dim]")
        return

    table = Table(title="Bundled Skills")
    table.add_column("Name", style="cyan")
    table.add_column("Description", style="white")
    for name in available:
        description = _skill_frontmatter(SKILLS_DIR / name).get("description", "")
        table.add_row(name, description)
    console.print(table)


@skills.command("install")
@click.argument("names", nargs=-1)
@click.option(
    "--scope",
    type=click.Choice(["user", "project"]),
    default="user",
    help="Install to ~/.claude/skills (user, default) or <repo>/.claude/skills (project)",
)
@click.option("--repo", "-r", default=".", help="Project root when --scope=project")
@click.option("--force", "-f", is_flag=True, help="Overwrite an already-installed skill")
def skills_install(names: tuple[str, ...], scope: str, repo: str, force: bool) -> None:
    """Install claude-reviewer's Claude Code skills so Claude knows the review workflow.

    Installs all bundled skills by default. Pass one or more names to install
    a subset, e.g. `claude-reviewer skills install claude-reviewer`.

    --scope user (default) installs to ~/.claude/skills, applying to every project.
    --scope project installs to <repo>/.claude/skills, applying to this repo only.
    """
    available = _available_skills()
    if not available:
        console.print("[red]Error: no bundled skills found in this install[/red]")
        sys.exit(1)

    targets = list(names) if names else available
    unknown = [n for n in targets if n not in available]
    if unknown:
        console.print(f"[red]Error: unknown skill(s): {', '.join(unknown)}[/red]")
        console.print(f"[dim]Available: {', '.join(available)}[/dim]")
        sys.exit(1)

    dest_root = (
        Path.home() / ".claude" / "skills"
        if scope == "user"
        else Path(repo).resolve() / ".claude" / "skills"
    )
    dest_root.mkdir(parents=True, exist_ok=True)

    installed = []
    for name in targets:
        dest = dest_root / name
        if dest.exists():
            if not force and not click.confirm(
                f"'{name}' is already installed at {dest} — overwrite?"
            ):
                console.print(f"[dim]Skipped {name}[/dim]")
                continue
            shutil.rmtree(dest)
        shutil.copytree(SKILLS_DIR / name, dest)
        console.print(f"[green]Installed {name}[/green] -> {dest}")
        installed.append(name)

    if installed:
        console.print(
            "\n[dim]Restart Claude Code (or start a new session) to pick up the new skill(s).[/dim]"
        )


if __name__ == "__main__":
    main()
