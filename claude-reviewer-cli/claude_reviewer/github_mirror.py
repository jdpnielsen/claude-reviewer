"""Turn GitHub REST API payloads into comments `claude-reviewer mirror` can
copy into a local PR.

This doesn't talk to GitHub itself: the agent fetches with `gh api` and pipes
the output in, so auth, pagination and which repo/PR to read all stay with
`gh`. Accepts any mix of the three PR comment endpoints' items:

- review comments   (repos/{o}/{r}/pulls/{n}/comments)  -> line comments/replies
- reviews           (repos/{o}/{r}/pulls/{n}/reviews)   -> PR-level comments
- issue comments    (repos/{o}/{r}/issues/{n}/comments) -> PR-level comments

Every mirrored author becomes a registered author named
"github:<login>", kind "agent" for a GitHub bot account (Copilot, CodeRabbit
and the like), otherwise "human". That prefix is the standard
marker: it tells the web UI and the agent that a comment came from GitHub and
that replying to it there means going back to GitHub.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

GITHUB_AUTHOR_PREFIX = "github:"

# GitHub review states -> the local review_action a PR-level comment carries.
_REVIEW_ACTIONS = {
    "APPROVED": "approve",
    "CHANGES_REQUESTED": "request_changes",
    "COMMENTED": "comment",
}


@dataclass
class MirrorItem:
    """One GitHub comment, normalized. `kind` is "line" for a review comment
    on the diff, "reply" for an answer in a review comment's thread, "pr" for
    a review body or a conversation-tab comment."""

    kind: str
    source_id: int
    source_url: str
    author: str  # "github:<login>"
    author_kind: str  # "human" | "agent"
    body: str
    created_at: str
    # "line" only
    path: str | None = None
    start_line: int | None = None
    end_line: int | None = None
    line_type: str = "new"
    # GitHub no longer places it on the current diff (`line` is null), so the
    # line numbers are from the commit it was written on, not ours.
    outdated: bool = False
    # "reply" only: the GitHub id of the thread's first comment
    in_reply_to: int | None = None
    # "pr" only
    review_action: str | None = None


@dataclass
class Skipped:
    source_url: str
    reason: str


def parse_payload(text: str) -> list[dict[str, Any]]:
    """Every object in `text`: one JSON value, or several back to back (what
    `gh api --paginate` and `{ gh api ...; gh api ...; }` both print), each
    an object or an array of objects."""
    decoder = json.JSONDecoder()
    items: list[dict[str, Any]] = []
    pos = 0
    while True:
        while pos < len(text) and text[pos].isspace():
            pos += 1
        if pos >= len(text):
            return items
        value, pos = decoder.raw_decode(text, pos)
        for item in value if isinstance(value, list) else [value]:
            if not isinstance(item, dict):
                raise ValueError(f"Expected JSON objects, got {type(item).__name__}")
            items.append(item)


def github_author(user: dict[str, Any] | None) -> tuple[str, str]:
    """The (name, kind) a GitHub user is registered as locally."""
    if not user:
        # A deleted account - GitHub shows these as "ghost".
        return f"{GITHUB_AUTHOR_PREFIX}ghost", "human"
    kind = "agent" if user.get("type") == "Bot" else "human"
    return f"{GITHUB_AUTHOR_PREFIX}{user['login']}", kind


def classify(obj: dict[str, Any]) -> MirrorItem | Skipped:
    """Normalize one API object, or say why it can't be mirrored."""
    url = obj.get("html_url") or str(obj.get("id", "?"))
    author, author_kind = github_author(obj.get("user"))
    body = obj.get("body") or ""
    common = {
        "source_id": obj["id"],
        "source_url": url,
        "author": author,
        "author_kind": author_kind,
        "body": body,
    }

    if "diff_hunk" in obj:  # review comment
        created_at = obj["created_at"]
        if obj.get("in_reply_to_id"):
            return MirrorItem(
                kind="reply", created_at=created_at, in_reply_to=obj["in_reply_to_id"], **common
            )
        if obj.get("subject_type") == "file":
            return Skipped(url, "file-level comments aren't supported yet")
        line = obj.get("line")
        start = obj.get("start_line")
        outdated = line is None
        if outdated:
            line = obj.get("original_line")
            start = obj.get("original_start_line")
        if line is None:
            return Skipped(url, "no line number")
        return MirrorItem(
            kind="line",
            created_at=created_at,
            path=obj["path"],
            start_line=start or line,
            end_line=line,
            line_type="old" if obj.get("side") == "LEFT" else "new",
            outdated=outdated,
            **common,
        )

    if "submitted_at" in obj and "state" in obj:  # review
        state = obj["state"]
        if state not in _REVIEW_ACTIONS:  # PENDING (a draft) or DISMISSED
            return Skipped(url, f"review state {state}")
        # A plain "Comment" review with no body is only a wrapper around its
        # line comments, which arrive separately. An approval or
        # changes-requested means something on its own.
        if state == "COMMENTED" and not body.strip():
            return Skipped(url, "empty review body")
        return MirrorItem(
            kind="pr",
            created_at=obj["submitted_at"],
            review_action=_REVIEW_ACTIONS[state],
            **common,
        )

    if "issue_url" in obj:  # conversation-tab comment
        return MirrorItem(
            kind="pr", created_at=obj["created_at"], review_action="comment", **common
        )

    return Skipped(url, "not a GitHub PR comment, review or review comment")


def plan(objects: list[dict[str, Any]]) -> tuple[list[MirrorItem], list[Skipped]]:
    """Classify everything, oldest first so a thread's first comment is
    always mirrored before its replies. A comment that appears twice (an
    endpoint fetched twice) is kept once."""
    items: dict[str, MirrorItem] = {}
    skipped: list[Skipped] = []
    for obj in objects:
        result = classify(obj)
        if isinstance(result, Skipped):
            skipped.append(result)
        else:
            items.setdefault(result.source_url, result)
    return sorted(items.values(), key=lambda i: i.created_at), skipped
