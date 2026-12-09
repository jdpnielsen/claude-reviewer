"""SQLite database operations for Claude Reviewer.

This module provides the data persistence layer for the Claude Reviewer application,
using SQLite with WAL mode for concurrent access. It handles:

- Pull Requests: Create, read, update, delete PRs with diff snapshots
- Comments: Line-level code review comments on PRs
- Reviews: Approval/changes-requested actions on PRs
- Comment Replies: Threaded discussions on comments
- Repo Conversations: Standalone code discussions independent of PRs

Database Schema:
    - pull_requests: Core PR metadata (title, refs, commits, status)
    - diff_snapshots: Versioned diff content for each PR revision
    - comments: Line-specific review comments
    - comment_replies: Replies to comments (threaded discussion)
    - reviews: Review decisions (approve/request changes)
    - repo_conversations: File-anchored discussions outside of PRs
    - repo_conversation_messages: Messages within repo conversations
    - reviewed_files: Web-UI "already reviewed" marks (relocated on sync here)
    - reviewed_commit_messages: the same, for commit messages rather than files

Usage:
    from claude_reviewer.database import init_db, create_pr, get_pr_by_uuid

    init_db()  # Initialize schema (safe to call multiple times)
    pr_uuid = create_pr(repo_path, title, base_ref, head_ref, ...)
    pr = get_pr_by_uuid(pr_uuid)
"""

from __future__ import annotations

import sqlite3
import uuid as uuid_lib
from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path
from typing import TYPE_CHECKING, Any

from .git_ops import get_global_git_user
from .models import (
    OPEN_PR_STATUSES,
    Author,
    Comment,
    CommentAnchor,
    CommentRelocationStatus,
    CommentRelocationUpdate,
    CommentReply,
    CommentResolutionMode,
    PRStatus,
    PullRequest,
    RepoConversation,
    RepoConversationMessage,
    RepoConversationStatus,
    ReviewAction,
    StackEntry,
    UpdatePRDiffResult,
)

# Re-export for CLI
__all__ = [
    "get_unanswered_pr_comments",
    "get_unanswered_conversations",
]

if TYPE_CHECKING:
    pass


# Default database path
DEFAULT_DB_DIR = Path.home() / ".claude-reviewer"
DEFAULT_DB_PATH = DEFAULT_DB_DIR / "data.db"

# Schema SQL
SCHEMA_SQL = """
-- Pull Requests table
CREATE TABLE IF NOT EXISTS pull_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT UNIQUE NOT NULL,
    repo_path TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    base_ref TEXT NOT NULL,
    head_ref TEXT NOT NULL,
    base_commit TEXT NOT NULL,
    head_commit TEXT NOT NULL,
    status TEXT DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_pr_uuid ON pull_requests(uuid);
CREATE INDEX IF NOT EXISTS idx_pr_repo ON pull_requests(repo_path);
CREATE INDEX IF NOT EXISTS idx_pr_status ON pull_requests(status);

-- Diff snapshots
CREATE TABLE IF NOT EXISTS diff_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pr_id INTEGER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL DEFAULT 1,
    diff_content TEXT NOT NULL,
    head_commit TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(pr_id, revision)
);

CREATE INDEX IF NOT EXISTS idx_diff_pr ON diff_snapshots(pr_id);

-- Comments table
CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT UNIQUE NOT NULL,
    pr_id INTEGER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL,
    line_number INTEGER NOT NULL,
    end_line_number INTEGER,
    commit_sha TEXT,
    target_type TEXT NOT NULL DEFAULT 'line',
    line_type TEXT DEFAULT 'new',
    content TEXT NOT NULL,
    resolved BOOLEAN DEFAULT FALSE,
    resolution_mode TEXT NOT NULL DEFAULT 'fix',
    review_action TEXT,
    anchor_content TEXT,
    anchor_context_before TEXT,
    anchor_context_after TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    author_id INTEGER REFERENCES authors(id),
    source_url TEXT,
    edited_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_comments_pr ON comments(pr_id);
CREATE INDEX IF NOT EXISTS idx_comments_file ON comments(pr_id, file_path);

-- Durable historical-SHA -> current-SHA mapping per PR, populated by
-- relocate_comments() on every sync. See CommitRelocation model.
CREATE TABLE IF NOT EXISTS commit_relocations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pr_id INTEGER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
    old_sha TEXT NOT NULL,
    new_sha TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(pr_id, old_sha)
);

CREATE INDEX IF NOT EXISTS idx_commit_relocations_pr ON commit_relocations(pr_id);

-- Reviews table
CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pr_id INTEGER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    summary TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_reviews_pr ON reviews(pr_id);

-- Authors table (human + agent identities)
CREATE TABLE IF NOT EXISTS authors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('human', 'agent')),
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    email TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_authors_kind ON authors(kind);

-- Settings table (default-author pointers only, not a generic KV store)
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Comment replies table
CREATE TABLE IF NOT EXISTS comment_replies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT UNIQUE NOT NULL,
    comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    author_id INTEGER NOT NULL REFERENCES authors(id),
    content TEXT NOT NULL,
    source_url TEXT,
    edited_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_replies_comment ON comment_replies(comment_id);

-- Repo-level conversations (independent of PRs)
CREATE TABLE IF NOT EXISTS repo_conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT UNIQUE NOT NULL,
    repo_path TEXT NOT NULL,
    file_path TEXT NOT NULL,
    line_number INTEGER NOT NULL,
    anchor_content TEXT,
    anchor_context_before TEXT,
    anchor_context_after TEXT,
    anchor_commit TEXT,
    status TEXT DEFAULT 'active',
    file_exists BOOLEAN DEFAULT TRUE,
    current_line_number INTEGER,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_repo_conv_uuid ON repo_conversations(uuid);
CREATE INDEX IF NOT EXISTS idx_repo_conv_repo ON repo_conversations(repo_path);
CREATE INDEX IF NOT EXISTS idx_repo_conv_file ON repo_conversations(repo_path, file_path);
CREATE INDEX IF NOT EXISTS idx_repo_conv_status ON repo_conversations(status);

-- Repo conversation messages
CREATE TABLE IF NOT EXISTS repo_conversation_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT UNIQUE NOT NULL,
    conversation_id INTEGER NOT NULL REFERENCES repo_conversations(id) ON DELETE CASCADE,
    author_id INTEGER NOT NULL REFERENCES authors(id),
    content TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_repo_conv_msg_conv ON repo_conversation_messages(conversation_id);

-- Files (optionally scoped to one commit) the reviewer flagged as already
-- looked at in the web UI. Written only by the web app, but declared here
-- too so the table exists whichever side creates the database first -
-- relocate_reviewed_files() runs from `update` and can't assume the web UI
-- has ever been opened. Keep in sync with lib/database.ts, which documents
-- why this needs two partial unique indexes instead of one UNIQUE(...).
CREATE TABLE IF NOT EXISTS reviewed_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pr_id INTEGER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL,
    commit_sha TEXT,
    content_hash TEXT NOT NULL,
    marked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_reviewed_files_pr ON reviewed_files(pr_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_reviewed_files_cumulative
    ON reviewed_files(pr_id, file_path) WHERE commit_sha IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_reviewed_files_commit
    ON reviewed_files(pr_id, file_path, commit_sha) WHERE commit_sha IS NOT NULL;

-- Commit messages the reviewer flagged as already looked at in the web UI,
-- tracked apart from the files the same commit touches. Written only by the
-- web app, declared here for the same reason as reviewed_files above:
-- relocate_reviewed_commit_messages() runs from `update`. Keep in sync with
-- lib/database.ts.
CREATE TABLE IF NOT EXISTS reviewed_commit_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pr_id INTEGER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
    commit_sha TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    marked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(pr_id, commit_sha)
);

CREATE INDEX IF NOT EXISTS idx_reviewed_commit_messages_pr
    ON reviewed_commit_messages(pr_id);
"""


def get_db_path() -> Path:
    """Get the database path, creating directory if needed."""
    DEFAULT_DB_DIR.mkdir(parents=True, exist_ok=True)
    return DEFAULT_DB_PATH


def generate_uuid() -> str:
    """Generate a short UUID for URLs."""
    return str(uuid_lib.uuid4())[:8]


@contextmanager
def get_connection(db_path: Path | None = None) -> Generator[sqlite3.Connection, None, None]:
    """Context manager for database connections."""
    path = db_path or get_db_path()
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA busy_timeout = 5000")
    conn.execute("PRAGMA synchronous = NORMAL")
    try:
        yield conn
        conn.commit()
        # Checkpoint WAL to ensure data is written to main db file
        # This prevents corruption when other processes read the database
        conn.execute("PRAGMA wal_checkpoint(PASSIVE)")
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: Path | None = None) -> None:
    """Initialize database schema and apply any pending migrations."""
    with get_connection(db_path) as conn:
        _rebuild_reply_tables_if_pre_authors(conn)
        conn.executescript(SCHEMA_SQL)
        _seed_authors(conn)
        _migrate_comments_end_line(conn)
        _migrate_comments_commit_sha(conn)
        _migrate_comments_target_type(conn)
        _migrate_comments_anchor(conn)
        _migrate_comments_status(conn)
        _migrate_comments_paired_range(conn)
        _migrate_comments_resolution_mode(conn)
        _migrate_comments_review_action(conn)
        _migrate_comments_author(conn)
        _migrate_source_url(conn)
        _migrate_edited_at(conn)


def _rebuild_reply_tables_if_pre_authors(conn: sqlite3.Connection) -> None:
    """A database created before the authors table existed has
    comment_replies/repo_conversation_messages in the old author-TEXT-column
    shape. Rather than backfill (existing reply data is not preserved - see
    the design spec), drop and let SCHEMA_SQL recreate both tables in the
    new author_id-based shape.
    """
    authors_exists = conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='authors'"
    ).fetchone()
    if not authors_exists:
        conn.execute("DROP TABLE IF EXISTS comment_replies")
        conn.execute("DROP TABLE IF EXISTS repo_conversation_messages")


def _seed_authors(conn: sqlite3.Connection) -> None:
    """Seeds the one-time default agent ('claude') and default human (from
    git config, if available) rows, plus the settings pointers to them.
    Guarded so it only inserts rows/pointers that don't exist yet - safe to
    call on every init_db() call.
    """
    agent_row = conn.execute("SELECT id FROM authors WHERE kind = 'agent'").fetchone()
    if agent_row:
        agent_id = agent_row["id"]
    else:
        cursor = conn.execute("INSERT INTO authors (kind, name) VALUES ('agent', 'claude')")
        agent_id = cursor.lastrowid

    human_row = conn.execute("SELECT id FROM authors WHERE kind = 'human'").fetchone()
    if human_row:
        human_id = human_row["id"]
    else:
        name, email = get_global_git_user()
        cursor = conn.execute(
            "INSERT INTO authors (kind, name, email) VALUES ('human', ?, ?)",
            (name or "reviewer", email),
        )
        human_id = cursor.lastrowid

    has_default_agent = conn.execute(
        "SELECT 1 FROM settings WHERE key = 'default_agent_author_id'"
    ).fetchone()
    if not has_default_agent:
        conn.execute(
            "INSERT INTO settings (key, value) VALUES ('default_agent_author_id', ?)",
            (str(agent_id),),
        )

    has_default_human = conn.execute(
        "SELECT 1 FROM settings WHERE key = 'default_human_author_id'"
    ).fetchone()
    if not has_default_human:
        conn.execute(
            "INSERT INTO settings (key, value) VALUES ('default_human_author_id', ?)",
            (str(human_id),),
        )


def _migrate_comments_end_line(conn: sqlite3.Connection) -> None:
    """Backfill end_line_number for databases created before multi-line comments existed."""
    columns = conn.execute("PRAGMA table_info(comments)").fetchall()
    if not any(col["name"] == "end_line_number" for col in columns):
        try:
            conn.execute("ALTER TABLE comments ADD COLUMN end_line_number INTEGER")
        except sqlite3.OperationalError as e:
            # A concurrent process may have added the column between the
            # check above and this ALTER.
            if "duplicate column" not in str(e).lower():
                raise
    conn.execute("UPDATE comments SET end_line_number = line_number WHERE end_line_number IS NULL")


def _migrate_comments_commit_sha(conn: sqlite3.Connection) -> None:
    """Add commit_sha for databases created before commit-by-commit review existed.

    NULL means "scoped to the cumulative view" - correct for every pre-existing
    comment, so unlike _migrate_comments_end_line, no backfill is needed.
    """
    columns = conn.execute("PRAGMA table_info(comments)").fetchall()
    if not any(col["name"] == "commit_sha" for col in columns):
        try:
            conn.execute("ALTER TABLE comments ADD COLUMN commit_sha TEXT")
        except sqlite3.OperationalError as e:
            if "duplicate column" not in str(e).lower():
                raise


def _migrate_comments_target_type(conn: sqlite3.Connection) -> None:
    """Add target_type for databases created before commit-message review existed.

    DEFAULT 'line' backfills every existing row correctly - every pre-existing
    comment is, in fact, a line comment.
    """
    columns = conn.execute("PRAGMA table_info(comments)").fetchall()
    if not any(col["name"] == "target_type" for col in columns):
        try:
            conn.execute("ALTER TABLE comments ADD COLUMN target_type TEXT NOT NULL DEFAULT 'line'")
        except sqlite3.OperationalError as e:
            if "duplicate column" not in str(e).lower():
                raise


def _migrate_comments_anchor(conn: sqlite3.Connection) -> None:
    """Add the content-anchor columns for databases created before comment
    relocation existed. NULL on every pre-existing row - relocate_comments()
    treats a NULL anchor as "can't content-relocate this one" and falls back
    to commit_sha-only relocation for it.
    """
    columns = conn.execute("PRAGMA table_info(comments)").fetchall()
    existing = {col["name"] for col in columns}
    for column in ("anchor_content", "anchor_context_before", "anchor_context_after"):
        if column not in existing:
            try:
                conn.execute(f"ALTER TABLE comments ADD COLUMN {column} TEXT")
            except sqlite3.OperationalError as e:
                if "duplicate column" not in str(e).lower():
                    raise


def _migrate_comments_status(conn: sqlite3.Connection) -> None:
    """Add status for databases created before comment relocation existed.

    DEFAULT 'active' is correct for every pre-existing row.
    """
    columns = conn.execute("PRAGMA table_info(comments)").fetchall()
    if not any(col["name"] == "status" for col in columns):
        try:
            conn.execute("ALTER TABLE comments ADD COLUMN status TEXT NOT NULL DEFAULT 'active'")
        except sqlite3.OperationalError as e:
            if "duplicate column" not in str(e).lower():
                raise


def _migrate_comments_review_action(conn: sqlite3.Connection) -> None:
    """Add review_action for databases created before an Approve review's
    summary was mirrored into a comment too.

    NULL is correct for every pre-existing row - a NULL review_action just
    means "not a review-summary comment," true of everything created before
    this column existed.
    """
    columns = conn.execute("PRAGMA table_info(comments)").fetchall()
    if not any(col["name"] == "review_action" for col in columns):
        try:
            conn.execute("ALTER TABLE comments ADD COLUMN review_action TEXT")
        except sqlite3.OperationalError as e:
            if "duplicate column" not in str(e).lower():
                raise


def _migrate_comments_paired_range(conn: sqlite3.Connection) -> None:
    """Add the opposite-side range for databases created before cross-side
    (deleted+added adjacent pair) comments existed. NULL on every
    pre-existing row - every pre-existing comment is, in fact, single-sided.
    """
    columns = conn.execute("PRAGMA table_info(comments)").fetchall()
    existing = {col["name"] for col in columns}
    for column in ("paired_line_number", "paired_end_line_number"):
        if column not in existing:
            try:
                conn.execute(f"ALTER TABLE comments ADD COLUMN {column} INTEGER")
            except sqlite3.OperationalError as e:
                if "duplicate column" not in str(e).lower():
                    raise


def _migrate_comments_resolution_mode(conn: sqlite3.Connection) -> None:
    """Add resolution_mode for databases created before per-comment
    resolution mode existed. DEFAULT 'fix' matches the implicit behavior
    every pre-existing comment already got: Claude just implemented it.
    """
    columns = conn.execute("PRAGMA table_info(comments)").fetchall()
    if not any(col["name"] == "resolution_mode" for col in columns):
        try:
            conn.execute(
                "ALTER TABLE comments ADD COLUMN resolution_mode TEXT NOT NULL DEFAULT 'fix'"
            )
        except sqlite3.OperationalError as e:
            if "duplicate column" not in str(e).lower():
                raise


def _migrate_comments_author(conn: sqlite3.Connection) -> None:
    """Add author_id for databases created before a comment could be written
    by an agent.

    Left NULL on every pre-existing row rather than backfilled, which reads as
    the human (see _COMMENT_SELECT) - true of nearly all of them.
    """
    columns = conn.execute("PRAGMA table_info(comments)").fetchall()
    if not any(col["name"] == "author_id" for col in columns):
        try:
            conn.execute("ALTER TABLE comments ADD COLUMN author_id INTEGER REFERENCES authors(id)")
        except sqlite3.OperationalError as e:
            if "duplicate column" not in str(e).lower():
                raise


def _migrate_source_url(conn: sqlite3.Connection) -> None:
    """Add source_url to comments and comment_replies for databases created
    before comments could be mirrored from a hosted PR (see `mirror`). NULL -
    a comment written here has no source elsewhere."""
    for table in ("comments", "comment_replies"):
        columns = conn.execute(f"PRAGMA table_info({table})").fetchall()
        if not any(col["name"] == "source_url" for col in columns):
            try:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN source_url TEXT")
            except sqlite3.OperationalError as e:
                if "duplicate column" not in str(e).lower():
                    raise


def _migrate_edited_at(conn: sqlite3.Connection) -> None:
    """Add edited_at to comments and comment_replies for databases created
    before their text could be changed after posting (`edit`, or editing a
    comment in the web UI). NULL - never edited."""
    for table in ("comments", "comment_replies"):
        columns = conn.execute(f"PRAGMA table_info({table})").fetchall()
        if not any(col["name"] == "edited_at" for col in columns):
            try:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN edited_at TIMESTAMP")
            except sqlite3.OperationalError as e:
                if "duplicate column" not in str(e).lower():
                    raise


def _row_to_pr(row: sqlite3.Row) -> PullRequest:
    """Convert a database row to a PullRequest object."""
    return PullRequest(
        id=row["id"],
        uuid=row["uuid"],
        repo_path=row["repo_path"],
        title=row["title"],
        description=row["description"] or "",
        base_ref=row["base_ref"],
        head_ref=row["head_ref"],
        base_commit=row["base_commit"],
        head_commit=row["head_commit"],
        status=PRStatus(row["status"]),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _row_to_comment(row: sqlite3.Row) -> Comment:
    """Convert a database row to a Comment object."""
    return Comment(
        id=row["id"],
        uuid=row["uuid"],
        pr_id=row["pr_id"],
        file_path=row["file_path"],
        line_number=row["line_number"],
        end_line_number=row["end_line_number"],
        commit_sha=row["commit_sha"],
        target_type=row["target_type"],
        line_type=row["line_type"],
        content=row["content"],
        resolved=bool(row["resolved"]),
        resolution_mode=CommentResolutionMode(row["resolution_mode"]),
        review_action=row["review_action"],
        anchor_content=row["anchor_content"],
        anchor_context_before=row["anchor_context_before"],
        anchor_context_after=row["anchor_context_after"],
        status=CommentRelocationStatus(row["status"]),
        created_at=row["created_at"],
        paired_line_number=row["paired_line_number"],
        paired_end_line_number=row["paired_end_line_number"],
        author=row["author"],
        author_kind=row["author_kind"],
        source_url=row["source_url"],
        edited_at=row["edited_at"],
    )


# Every comment read goes through this, so author/author_kind are always
# filled in. LEFT JOIN, not JOIN: author_id is NULL on a comment written before
# the column existed, or by a web UI that predates it, and those read as the
# human.
_COMMENT_SELECT = """
    SELECT c.*, a.name AS author, COALESCE(a.kind, 'human') AS author_kind
    FROM comments c
    LEFT JOIN authors a ON a.id = c.author_id
"""


def _row_to_author(row: sqlite3.Row) -> Author:
    """Convert a database row to an Author object."""
    return Author(
        id=row["id"],
        kind=row["kind"],
        name=row["name"],
        email=row["email"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


# =============================================================================
# Pull Request Operations
# =============================================================================


def create_pr(
    repo_path: str,
    title: str,
    base_ref: str,
    head_ref: str,
    base_commit: str,
    head_commit: str,
    diff: str,
    description: str = "",
) -> str:
    """Create a new PR and return its UUID."""
    pr_uuid = generate_uuid()

    with get_connection() as conn:
        cursor = conn.execute(
            """
            INSERT INTO pull_requests
            (uuid, repo_path, title, description, base_ref, head_ref, base_commit, head_commit)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (pr_uuid, repo_path, title, description, base_ref, head_ref, base_commit, head_commit),
        )
        pr_id = cursor.lastrowid

        # Store initial diff snapshot
        conn.execute(
            """
            INSERT INTO diff_snapshots (pr_id, revision, diff_content, head_commit)
            VALUES (?, 1, ?, ?)
            """,
            (pr_id, diff, head_commit),
        )

    return pr_uuid


def get_pr_by_uuid(pr_uuid: str) -> PullRequest | None:
    """Get a PR by its UUID."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM pull_requests WHERE uuid = ?",
            (pr_uuid,),
        ).fetchone()

        if row:
            return _row_to_pr(row)
    return None


def get_pr_by_id(pr_id: int) -> PullRequest | None:
    """Get a PR by its ID."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM pull_requests WHERE id = ?",
            (pr_id,),
        ).fetchone()

        if row:
            return _row_to_pr(row)
    return None


def list_prs(
    repo_path: str | None = None,
    status: PRStatus | None = None,
    limit: int = 50,
) -> list[PullRequest]:
    """List PRs with optional filters."""
    query = "SELECT * FROM pull_requests WHERE 1=1"
    params: list[Any] = []

    if repo_path:
        query += " AND repo_path = ?"
        params.append(repo_path)

    if status:
        query += " AND status = ?"
        params.append(status.value)

    query += " ORDER BY updated_at DESC LIMIT ?"
    params.append(limit)

    with get_connection() as conn:
        rows = conn.execute(query, params).fetchall()
        return [_row_to_pr(row) for row in rows]


def list_open_prs(repo_path: str) -> list[PullRequest]:
    """Every open (pending, approved or changes_requested) PR in a repo,
    oldest first - the pool a stack is derived from."""
    placeholders = ", ".join("?" for _ in OPEN_PR_STATUSES)
    with get_connection() as conn:
        rows = conn.execute(
            f"""
            SELECT * FROM pull_requests
            WHERE repo_path = ? AND status IN ({placeholders})
            ORDER BY created_at, id
            """,
            (repo_path, *(s.value for s in OPEN_PR_STATUSES)),
        ).fetchall()
        return [_row_to_pr(row) for row in rows]


# Stacks aren't stored: a PR's parent is the open PR in the same repo whose
# head branch is this PR's base branch, so a stack is whatever chain of
# branches the open PRs happen to form. Closing or merging a PR takes it out
# of the pool, which makes its children roots of their own until they're
# retargeted.


def _find_parent(pr: PullRequest, pool: list[PullRequest]) -> PullRequest | None:
    return next((p for p in pool if p.head_ref == pr.base_ref and p.uuid != pr.uuid), None)


def _find_children(pr: PullRequest, pool: list[PullRequest]) -> list[PullRequest]:
    return [p for p in pool if p.base_ref == pr.head_ref and p.uuid != pr.uuid]


def get_parent_pr(pr: PullRequest) -> PullRequest | None:
    """The open PR this one is stacked on, if any."""
    return _find_parent(pr, list_open_prs(pr.repo_path))


def get_child_prs(pr: PullRequest) -> list[PullRequest]:
    """The open PRs stacked directly on this one."""
    return _find_children(pr, list_open_prs(pr.repo_path))


def get_stack(pr: PullRequest) -> list[StackEntry]:
    """The whole stack this PR belongs to, depth-first from its root.

    A PR that isn't stacked comes back as a stack of one. A merged or closed
    PR isn't in the open pool, so it's a stack of one too - its old children
    no longer count it as their parent.
    """
    pool = list_open_prs(pr.repo_path)
    if not any(p.uuid == pr.uuid for p in pool):
        return [StackEntry(pr=pr, depth=0)]

    root = pr
    seen = {root.uuid}
    while (parent := _find_parent(root, pool)) and parent.uuid not in seen:
        root = parent
        seen.add(root.uuid)

    entries: list[StackEntry] = []
    visited: set[str] = set()

    def walk(node: PullRequest, depth: int) -> None:
        # visited guards against a branch cycle (a -> b -> a), which git
        # allows in PR metadata even though it can't describe real history.
        if node.uuid in visited:
            return
        visited.add(node.uuid)
        entries.append(StackEntry(pr=node, depth=depth))
        for child in _find_children(node, pool):
            walk(child, depth + 1)

    walk(root, 0)
    return entries


def update_pr_status(pr_uuid: str, status: PRStatus) -> bool:
    """Update PR status."""
    with get_connection() as conn:
        cursor = conn.execute(
            """
            UPDATE pull_requests
            SET status = ?, updated_at = CURRENT_TIMESTAMP
            WHERE uuid = ?
            """,
            (status.value, pr_uuid),
        )
        return bool(cursor.rowcount > 0)


def update_pr_metadata(
    pr_uuid: str,
    title: str | None = None,
    description: str | None = None,
    base_ref: str | None = None,
    head_ref: str | None = None,
    repo_path: str | None = None,
) -> bool:
    """Update a PR's editable metadata, leaving any field passed as None alone.

    None means "leave alone" rather than "clear", so an empty string is a real
    value: passing description="" blanks the description.

    Only touches the pull_requests row: retargeting base_ref, head_ref or
    repo_path does not by itself re-diff the PR, so callers are expected to
    follow up with update_pr_diff().
    """
    fields: list[str] = []
    values: list[str] = []
    if title is not None:
        fields.append("title = ?")
        values.append(title)
    if description is not None:
        fields.append("description = ?")
        values.append(description)
    if base_ref is not None:
        fields.append("base_ref = ?")
        values.append(base_ref)
    if head_ref is not None:
        fields.append("head_ref = ?")
        values.append(head_ref)
    if repo_path is not None:
        fields.append("repo_path = ?")
        values.append(repo_path)

    if not fields:
        return False

    with get_connection() as conn:
        cursor = conn.execute(
            f"""
            UPDATE pull_requests
            SET {", ".join(fields)}, updated_at = CURRENT_TIMESTAMP
            WHERE uuid = ?
            """,
            (*values, pr_uuid),
        )
        return bool(cursor.rowcount > 0)


def delete_pr(pr_uuid: str) -> bool:
    """Delete a PR and all associated data."""
    with get_connection() as conn:
        cursor = conn.execute(
            "DELETE FROM pull_requests WHERE uuid = ?",
            (pr_uuid,),
        )
        return bool(cursor.rowcount > 0)


def update_pr_diff(
    pr_uuid: str, diff: str, head_commit: str, base_commit: str
) -> UpdatePRDiffResult:
    """Add a new diff snapshot and return the new revision number.

    Refreshes both head_commit and base_commit: the base branch may have moved
    since the PR was created (or last updated), and re-resolving base_ref each
    time keeps the diff scoped to the PR's actual changes instead of also
    picking up whatever landed on the base branch in the meantime.
    """
    with get_connection() as conn:
        # Get PR ID, current commits, and current max revision
        pr = conn.execute(
            "SELECT id, base_commit, head_commit FROM pull_requests WHERE uuid = ?",
            (pr_uuid,),
        ).fetchone()

        if not pr:
            raise ValueError(f"PR {pr_uuid} not found")

        pr_id = pr["id"]

        # Get max revision
        max_rev = conn.execute(
            "SELECT MAX(revision) as max_rev FROM diff_snapshots WHERE pr_id = ?",
            (pr_id,),
        ).fetchone()

        new_revision = (max_rev["max_rev"] or 0) + 1

        # Insert new snapshot
        conn.execute(
            """
            INSERT INTO diff_snapshots (pr_id, revision, diff_content, head_commit)
            VALUES (?, ?, ?, ?)
            """,
            (pr_id, new_revision, diff, head_commit),
        )

        # Update PR head/base commits and timestamp
        conn.execute(
            """
            UPDATE pull_requests
            SET head_commit = ?, base_commit = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (head_commit, base_commit, pr_id),
        )

        return UpdatePRDiffResult(
            revision=new_revision,
            old_base_commit=pr["base_commit"],
            old_head_commit=pr["head_commit"],
        )


def get_latest_diff(pr_uuid: str) -> str | None:
    """Get the latest diff content for a PR."""
    with get_connection() as conn:
        pr = conn.execute(
            "SELECT id FROM pull_requests WHERE uuid = ?",
            (pr_uuid,),
        ).fetchone()

        if not pr:
            return None

        row = conn.execute(
            """
            SELECT diff_content FROM diff_snapshots
            WHERE pr_id = ? ORDER BY revision DESC LIMIT 1
            """,
            (pr["id"],),
        ).fetchone()

        return row["diff_content"] if row else None


# =============================================================================
# Comment Operations
# =============================================================================


def add_comment(
    pr_uuid: str,
    file_path: str,
    line_number: int,
    content: str,
    line_type: str = "new",
    end_line_number: int | None = None,
    commit_sha: str | None = None,
    target_type: str = "line",
    resolution_mode: CommentResolutionMode = CommentResolutionMode.FIX,
    review_action: str | None = None,
    anchor: CommentAnchor | None = None,
    author: str = "me",
    source_url: str | None = None,
    status: CommentRelocationStatus = CommentRelocationStatus.ACTIVE,
) -> str:
    """Add a comment to a PR and return its UUID.

    `author` takes the same values as add_reply's. `source_url` is where a
    mirrored comment lives on the hosted PR (see `mirror`); `status` is
    ORPHANED for one whose line can't be placed on this PR's diff. `anchor` is what
    relocate_comments() searches for after a rebase/amend - see
    capture_anchor.
    """
    comment_uuid = generate_uuid()
    resolved_end_line = end_line_number if end_line_number is not None else line_number
    author_id = _resolve_author_id(author)

    with get_connection() as conn:
        pr = conn.execute(
            "SELECT id, status FROM pull_requests WHERE uuid = ?",
            (pr_uuid,),
        ).fetchone()

        if not pr:
            raise ValueError(f"PR {pr_uuid} not found")

        conn.execute(
            """
            INSERT INTO comments (
                uuid, pr_id, file_path, line_number, end_line_number, commit_sha, target_type,
                line_type, content, resolution_mode, review_action, anchor_content,
                anchor_context_before, anchor_context_after, author_id, source_url, status
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                comment_uuid,
                pr["id"],
                file_path,
                line_number,
                resolved_end_line,
                commit_sha,
                target_type,
                line_type,
                content,
                resolution_mode.value,
                review_action,
                anchor.content if anchor else None,
                anchor.context_before if anchor else None,
                anchor.context_after if anchor else None,
                author_id,
                source_url,
                status.value,
            ),
        )

        # Update PR timestamp
        conn.execute(
            "UPDATE pull_requests SET updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (pr["id"],),
        )

    return comment_uuid


def get_comments(
    pr_uuid: str,
    unresolved_only: bool = False,
    file_path: str | None = None,
) -> list[Comment]:
    """Get comments for a PR."""
    with get_connection() as conn:
        pr = conn.execute(
            "SELECT id FROM pull_requests WHERE uuid = ?",
            (pr_uuid,),
        ).fetchone()

        if not pr:
            return []

        query = f"{_COMMENT_SELECT} WHERE c.pr_id = ?"
        params: list[Any] = [pr["id"]]

        if unresolved_only:
            query += " AND c.resolved = FALSE"

        if file_path:
            query += " AND c.file_path = ?"
            params.append(file_path)

        query += " ORDER BY c.file_path, c.line_number"

        rows = conn.execute(query, params).fetchall()
        return [_row_to_comment(row) for row in rows]


def resolve_comment(comment_uuid: str, resolved: bool = True) -> bool:
    """Mark a comment as resolved or unresolved."""
    with get_connection() as conn:
        cursor = conn.execute(
            "UPDATE comments SET resolved = ? WHERE uuid = ?",
            (resolved, comment_uuid),
        )
        return bool(cursor.rowcount > 0)


def apply_comment_relocations(relocations: list[CommentRelocationUpdate]) -> None:
    """Apply a batch of relocated coordinates to comments in one transaction."""
    if not relocations:
        return
    with get_connection() as conn:
        for r in relocations:
            conn.execute(
                """
                UPDATE comments
                SET commit_sha = ?, file_path = ?, line_number = ?, end_line_number = ?, status = ?,
                    paired_line_number = ?, paired_end_line_number = ?
                WHERE id = ?
                """,
                (
                    r.commit_sha,
                    r.file_path,
                    r.line_number,
                    r.end_line_number,
                    r.status.value,
                    r.paired_line_number,
                    r.paired_end_line_number,
                    r.comment_id,
                ),
            )


def move_comment(
    comment_uuid: str,
    file_path: str,
    line_number: int,
    end_line_number: int,
    line_type: str,
    commit_sha: str | None,
    anchor: CommentAnchor,
) -> None:
    """Re-anchor a line comment by hand, for one relocate_comments() couldn't
    follow. Takes a fresh anchor so later syncs track the new spot, and
    marks the comment active again. Any old-side pairing from the web UI is
    dropped, since it described the old location."""
    with get_connection() as conn:
        cursor = conn.execute(
            """
            UPDATE comments
            SET file_path = ?, line_number = ?, end_line_number = ?, line_type = ?,
                commit_sha = ?, anchor_content = ?, anchor_context_before = ?,
                anchor_context_after = ?, status = ?, paired_line_number = NULL,
                paired_end_line_number = NULL
            WHERE uuid = ?
            """,
            (
                file_path,
                line_number,
                end_line_number,
                line_type,
                commit_sha,
                anchor.content,
                anchor.context_before,
                anchor.context_after,
                CommentRelocationStatus.ACTIVE.value,
                comment_uuid,
            ),
        )
        if cursor.rowcount == 0:
            raise ValueError(f"Comment {comment_uuid} not found")


def upsert_commit_relocation(pr_uuid: str, old_sha: str, new_sha: str) -> None:
    """Upsert an old-SHA -> new-SHA mapping for a PR, collapsing chains
    eagerly: any existing row whose new_sha *was* old_sha (from an earlier
    sync) is rewritten to point straight at new_sha, so a link from several
    syncs ago still resolves in a single indexed lookup (see
    lookup_commit_relocation) instead of needing to walk a chain.
    """
    with get_connection() as conn:
        pr = conn.execute(
            "SELECT id FROM pull_requests WHERE uuid = ?",
            (pr_uuid,),
        ).fetchone()
        if not pr:
            raise ValueError(f"PR {pr_uuid} not found")

        conn.execute(
            "UPDATE commit_relocations SET new_sha = ? WHERE pr_id = ? AND new_sha = ?",
            (new_sha, pr["id"], old_sha),
        )
        conn.execute(
            """
            INSERT INTO commit_relocations (pr_id, old_sha, new_sha)
            VALUES (?, ?, ?)
            ON CONFLICT(pr_id, old_sha) DO UPDATE SET new_sha = excluded.new_sha
            """,
            (pr["id"], old_sha, new_sha),
        )


def lookup_commit_relocation(pr_uuid: str, old_sha: str) -> str | None:
    """Resolves a historical SHA (from a stale `?commit=` link, or a
    comment's commit_sha) to whatever it currently maps to, if this PR has
    ever seen a sync that rewrote it. None means either the SHA is still
    current or was never part of this PR - the caller can't distinguish
    those from this alone.
    """
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT cr.new_sha as new_sha
            FROM commit_relocations cr
            JOIN pull_requests pr ON pr.id = cr.pr_id
            WHERE pr.uuid = ? AND cr.old_sha = ?
            """,
            (pr_uuid, old_sha),
        ).fetchone()
        return row["new_sha"] if row else None


# =============================================================================
# Reviewed File Operations
# =============================================================================


def relocate_reviewed_files(pr_uuid: str, matched: dict[str, str]) -> int:
    """Re-point every per-commit reviewed mark at the SHA its commit was
    rewritten to by a rebase/amend, so the web UI's marks survive a
    `claude-reviewer update`. `matched` is compute_commit_correspondence()'s
    old -> new mapping; pairs where the SHA is unchanged are skipped.
    Returns how many marks moved. Mirrors relocateReviewedFiles in
    lib/database.ts.

    `content_hash` rides along untouched, which is the whole point: whether a
    relocated mark still counts stays a pure content question, answered by
    the web app re-hashing the file at the *new* SHA. A commit the rebase
    carried over verbatim keeps its marks; one whose content really did
    change has them go stale, exactly as it would have without the rebase.

    Marks whose commit went unmatched (dropped, squashed, split in two) are
    deliberately left where they are rather than deleted: nothing reads them
    while their SHA is absent from the commit list, and dropping them would
    permanently discard review state on what may well be a half-finished
    rebase the user is about to undo.
    """
    moves = {old: new for old, new in matched.items() if old != new}
    if not moves:
        return 0

    with get_connection() as conn:
        pr = conn.execute(
            "SELECT id FROM pull_requests WHERE uuid = ?",
            (pr_uuid,),
        ).fetchone()
        if not pr:
            return 0

        # Read every affected row up front, then delete and re-insert, rather
        # than UPDATEing one SHA at a time: a mapping that chains (A -> B
        # while B -> C) would otherwise let the first pair overwrite the
        # second pair's source rows before they were ever read.
        placeholders = ", ".join("?" for _ in moves)
        rows = conn.execute(
            f"""
            SELECT file_path, commit_sha, content_hash, marked_at
            FROM reviewed_files
            WHERE pr_id = ? AND commit_sha IN ({placeholders})
            """,
            (pr["id"], *moves),
        ).fetchall()
        if not rows:
            return 0

        for row in rows:
            conn.execute(
                "DELETE FROM reviewed_files WHERE pr_id = ? AND file_path = ? AND commit_sha = ?",
                (pr["id"], row["file_path"], row["commit_sha"]),
            )
        for row in rows:
            # OR REPLACE so a mark already sitting on the destination SHA is
            # superseded by the one moving onto it (same file, same commit,
            # and the moved one is the mark the reviewer actually made
            # against this content).
            conn.execute(
                """
                INSERT OR REPLACE INTO reviewed_files
                    (pr_id, file_path, commit_sha, content_hash, marked_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    pr["id"],
                    row["file_path"],
                    moves[row["commit_sha"]],
                    row["content_hash"],
                    row["marked_at"],
                ),
            )

        return len(rows)


def relocate_reviewed_commit_messages(pr_uuid: str, matched: dict[str, str]) -> int:
    """The reviewed_commit_messages counterpart of relocate_reviewed_files() -
    same rebase problem, same resolution (see that function for why
    content_hash rides along untouched and why unmatched commits keep their
    marks). Simpler only because the row's identity is the commit SHA alone,
    so a chained mapping is handled by deleting every source row before
    re-inserting. Mirrors relocateReviewedCommitMessages in lib/database.ts.
    """
    moves = {old: new for old, new in matched.items() if old != new}
    if not moves:
        return 0

    with get_connection() as conn:
        pr = conn.execute(
            "SELECT id FROM pull_requests WHERE uuid = ?",
            (pr_uuid,),
        ).fetchone()
        if not pr:
            return 0

        placeholders = ", ".join("?" for _ in moves)
        rows = conn.execute(
            f"""
            SELECT commit_sha, content_hash, marked_at
            FROM reviewed_commit_messages
            WHERE pr_id = ? AND commit_sha IN ({placeholders})
            """,
            (pr["id"], *moves),
        ).fetchall()
        if not rows:
            return 0

        for row in rows:
            conn.execute(
                "DELETE FROM reviewed_commit_messages WHERE pr_id = ? AND commit_sha = ?",
                (pr["id"], row["commit_sha"]),
            )
        for row in rows:
            conn.execute(
                """
                INSERT OR REPLACE INTO reviewed_commit_messages
                    (pr_id, commit_sha, content_hash, marked_at)
                VALUES (?, ?, ?, ?)
                """,
                (
                    pr["id"],
                    moves[row["commit_sha"]],
                    row["content_hash"],
                    row["marked_at"],
                ),
            )

        return len(rows)


# =============================================================================
# Review Operations
# =============================================================================


def submit_review(
    pr_uuid: str,
    action: ReviewAction,
    summary: str | None = None,
) -> bool:
    """Submit a review for a PR."""
    with get_connection() as conn:
        pr = conn.execute(
            "SELECT id FROM pull_requests WHERE uuid = ?",
            (pr_uuid,),
        ).fetchone()

        if not pr:
            raise ValueError(f"PR {pr_uuid} not found")

        # Insert review record
        conn.execute(
            """
            INSERT INTO reviews (pr_id, action, summary)
            VALUES (?, ?, ?)
            """,
            (pr["id"], action.value, summary),
        )

        # Update PR status
        new_status = (
            PRStatus.APPROVED if action == ReviewAction.APPROVE else PRStatus.CHANGES_REQUESTED
        )
        conn.execute(
            """
            UPDATE pull_requests
            SET status = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (new_status.value, pr["id"]),
        )

        return True


def get_reviews(pr_uuid: str) -> list[dict[str, Any]]:
    """Get all reviews for a PR."""
    with get_connection() as conn:
        pr = conn.execute(
            "SELECT id FROM pull_requests WHERE uuid = ?",
            (pr_uuid,),
        ).fetchone()

        if not pr:
            return []

        rows = conn.execute(
            """
            SELECT * FROM reviews WHERE pr_id = ? ORDER BY created_at DESC
            """,
            (pr["id"],),
        ).fetchall()

        return [dict(row) for row in rows]


# =============================================================================
# Comment Reply Operations
# =============================================================================


def _row_to_reply(row: sqlite3.Row) -> CommentReply:
    """Convert a database row to a CommentReply object."""
    return CommentReply(
        id=row["id"],
        uuid=row["uuid"],
        comment_id=row["comment_id"],
        author_id=row["author_id"],
        author=row["author"],
        author_kind=row["author_kind"],
        content=row["content"],
        created_at=row["created_at"],
        source_url=row["source_url"],
        edited_at=row["edited_at"],
    )


def _resolve_author_id(author: str) -> int:
    """Resolve a CLI --author value (or an internal call's literal) to an
    author_id. "me" and "claude" are pointer-based sentinels; anything else
    must be an exact (case-insensitive) registered author name."""
    if author == "me":
        return get_default_human_author().id
    if author == "claude":
        return get_default_agent_author().id
    found = get_author_by_name(author)
    if not found:
        raise ValueError(
            f"Unknown author '{author}'. Run 'claude-reviewer authors list' to see "
            "registered authors, or 'claude-reviewer authors add' to register a new one."
        )
    return found.id


def add_reply(
    comment_uuid: str,
    content: str,
    author: str = "claude",
    source_url: str | None = None,
) -> str:
    """Add a reply to a comment and return its UUID."""
    reply_uuid = generate_uuid()
    author_id = _resolve_author_id(author)

    with get_connection() as conn:
        comment = conn.execute(
            "SELECT id, pr_id FROM comments WHERE uuid = ?",
            (comment_uuid,),
        ).fetchone()

        if not comment:
            raise ValueError(f"Comment {comment_uuid} not found")

        conn.execute(
            """
            INSERT INTO comment_replies (uuid, comment_id, author_id, content, source_url)
            VALUES (?, ?, ?, ?, ?)
            """,
            (reply_uuid, comment["id"], author_id, content, source_url),
        )

        # Update PR timestamp
        conn.execute(
            "UPDATE pull_requests SET updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (comment["pr_id"],),
        )

    return reply_uuid


def get_replies(comment_uuid: str) -> list[CommentReply]:
    """Get all replies for a comment."""
    with get_connection() as conn:
        comment = conn.execute(
            "SELECT id FROM comments WHERE uuid = ?",
            (comment_uuid,),
        ).fetchone()

        if not comment:
            return []

        rows = conn.execute(
            """
            SELECT cr.id, cr.uuid, cr.comment_id, cr.author_id,
                   a.name AS author, a.kind AS author_kind, cr.content, cr.source_url,
                   cr.edited_at, cr.created_at
            FROM comment_replies cr
            JOIN authors a ON a.id = cr.author_id
            WHERE cr.comment_id = ? ORDER BY cr.created_at
            """,
            (comment["id"],),
        ).fetchall()

        return [_row_to_reply(row) for row in rows]


def get_reply_by_uuid(reply_uuid: str) -> CommentReply | None:
    """Get a reply by its UUID."""
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT cr.id, cr.uuid, cr.comment_id, cr.author_id,
                   a.name AS author, a.kind AS author_kind, cr.content, cr.source_url,
                   cr.edited_at, cr.created_at
            FROM comment_replies cr
            JOIN authors a ON a.id = cr.author_id
            WHERE cr.uuid = ?
            """,
            (reply_uuid,),
        ).fetchone()
    return _row_to_reply(row) if row else None


def get_comment_by_id(comment_id: int) -> Comment | None:
    """Get a comment by its row id - what a reply's comment_id holds."""
    with get_connection() as conn:
        row = conn.execute(f"{_COMMENT_SELECT} WHERE c.id = ?", (comment_id,)).fetchone()
    return _row_to_comment(row) if row else None


def _touch_pr_of_comment(conn: sqlite3.Connection, comment_id: int) -> None:
    conn.execute(
        """
        UPDATE pull_requests SET updated_at = CURRENT_TIMESTAMP
        WHERE id = (SELECT pr_id FROM comments WHERE id = ?)
        """,
        (comment_id,),
    )


def update_comment_content(comment_uuid: str, content: str) -> bool:
    """Replace a comment's text, stamping edited_at."""
    with get_connection() as conn:
        row = conn.execute("SELECT id FROM comments WHERE uuid = ?", (comment_uuid,)).fetchone()
        if not row:
            return False
        conn.execute(
            "UPDATE comments SET content = ?, edited_at = CURRENT_TIMESTAMP WHERE id = ?",
            (content, row["id"]),
        )
        _touch_pr_of_comment(conn, row["id"])
    return True


def update_reply_content(reply_uuid: str, content: str) -> bool:
    """Replace a reply's text, stamping edited_at."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT id, comment_id FROM comment_replies WHERE uuid = ?", (reply_uuid,)
        ).fetchone()
        if not row:
            return False
        conn.execute(
            "UPDATE comment_replies SET content = ?, edited_at = CURRENT_TIMESTAMP WHERE id = ?",
            (content, row["id"]),
        )
        _touch_pr_of_comment(conn, row["comment_id"])
    return True


def delete_comment(comment_uuid: str) -> bool:
    """Delete a comment and, by cascade, its replies."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT id, pr_id FROM comments WHERE uuid = ?", (comment_uuid,)
        ).fetchone()
        if not row:
            return False
        conn.execute("DELETE FROM comments WHERE id = ?", (row["id"],))
        conn.execute(
            "UPDATE pull_requests SET updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (row["pr_id"],),
        )
    return True


def delete_reply(reply_uuid: str) -> bool:
    """Delete one reply."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT id, comment_id FROM comment_replies WHERE uuid = ?", (reply_uuid,)
        ).fetchone()
        if not row:
            return False
        conn.execute("DELETE FROM comment_replies WHERE id = ?", (row["id"],))
        _touch_pr_of_comment(conn, row["comment_id"])
    return True


def get_mirrored_source_urls(pr_uuid: str) -> dict[str, str]:
    """Map each source_url already mirrored into this PR - comments and
    replies alike - to the local comment UUID it lives in (a reply's maps to
    its parent's), so `mirror` can skip what it already copied and attach new
    replies to the right thread."""
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT c.source_url, c.uuid FROM comments c
            JOIN pull_requests p ON p.id = c.pr_id
            WHERE p.uuid = ? AND c.source_url IS NOT NULL
            UNION ALL
            SELECT cr.source_url, c.uuid FROM comment_replies cr
            JOIN comments c ON c.id = cr.comment_id
            JOIN pull_requests p ON p.id = c.pr_id
            WHERE p.uuid = ? AND cr.source_url IS NOT NULL
            """,
            (pr_uuid, pr_uuid),
        ).fetchall()
    return {row[0]: row[1] for row in rows}


def get_comment_by_uuid(comment_uuid: str) -> Comment | None:
    """Get a comment by its UUID."""
    with get_connection() as conn:
        row = conn.execute(
            f"{_COMMENT_SELECT} WHERE c.uuid = ?",
            (comment_uuid,),
        ).fetchone()

        if row:
            return _row_to_comment(row)
    return None


def get_comments_with_replies(
    pr_uuid: str,
    unresolved_only: bool = False,
) -> list[tuple[Comment, list[CommentReply]]]:
    """Get comments for a PR with their replies."""
    comments_list = get_comments(pr_uuid, unresolved_only=unresolved_only)
    result = []
    for comment in comments_list:
        replies = get_replies(comment.uuid)
        result.append((comment, replies))
    return result


# =============================================================================
# Repo Conversation Operations
# =============================================================================


def _row_to_repo_conversation(row: sqlite3.Row) -> RepoConversation:
    """Convert a database row to a RepoConversation object."""
    return RepoConversation(
        id=row["id"],
        uuid=row["uuid"],
        repo_path=row["repo_path"],
        file_path=row["file_path"],
        line_number=row["line_number"],
        anchor_content=row["anchor_content"],
        anchor_context_before=row["anchor_context_before"],
        anchor_context_after=row["anchor_context_after"],
        anchor_commit=row["anchor_commit"],
        status=RepoConversationStatus(row["status"]),
        file_exists=bool(row["file_exists"]),
        current_line_number=row["current_line_number"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _row_to_repo_message(row: sqlite3.Row) -> RepoConversationMessage:
    """Convert a database row to a RepoConversationMessage object."""
    return RepoConversationMessage(
        id=row["id"],
        uuid=row["uuid"],
        conversation_id=row["conversation_id"],
        author_id=row["author_id"],
        author=row["author"],
        author_kind=row["author_kind"],
        content=row["content"],
        created_at=row["created_at"],
    )


def _resolve_message_author_id(author_hint: str) -> int:
    """Resolve the repo-conversation author hint: 'claude' attributes to the
    default agent, anything else (including the historical default 'user')
    attributes to the default human."""
    if author_hint == "claude":
        return get_default_agent_author().id
    return get_default_human_author().id


def create_repo_conversation(
    repo_path: str,
    file_path: str,
    line_number: int,
    content: str,
    author: str = "user",
    anchor_content: str | None = None,
    anchor_context_before: str | None = None,
    anchor_context_after: str | None = None,
    anchor_commit: str | None = None,
) -> str:
    """Create a new repo conversation with initial message and return its UUID."""
    conv_uuid = generate_uuid()
    msg_uuid = generate_uuid()
    author_id = _resolve_message_author_id(author)

    with get_connection() as conn:
        cursor = conn.execute(
            """
            INSERT INTO repo_conversations
            (uuid, repo_path, file_path, line_number, anchor_content,
             anchor_context_before, anchor_context_after, anchor_commit, current_line_number)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                conv_uuid,
                repo_path,
                file_path,
                line_number,
                anchor_content,
                anchor_context_before,
                anchor_context_after,
                anchor_commit,
                line_number,
            ),
        )
        conv_id = cursor.lastrowid

        # Add initial message
        conn.execute(
            """
            INSERT INTO repo_conversation_messages (uuid, conversation_id, author_id, content)
            VALUES (?, ?, ?, ?)
            """,
            (msg_uuid, conv_id, author_id, content),
        )

    return conv_uuid


def get_repo_conversation(conv_uuid: str) -> RepoConversation | None:
    """Get a repo conversation by its UUID."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM repo_conversations WHERE uuid = ?",
            (conv_uuid,),
        ).fetchone()

        if row:
            return _row_to_repo_conversation(row)
    return None


def list_repo_conversations(
    repo_path: str,
    file_path: str | None = None,
    status: RepoConversationStatus | None = None,
) -> list[RepoConversation]:
    """List repo conversations with optional filters."""
    query = "SELECT * FROM repo_conversations WHERE repo_path = ?"
    params: list[Any] = [repo_path]

    if file_path:
        query += " AND file_path = ?"
        params.append(file_path)

    if status:
        query += " AND status = ?"
        params.append(status.value)

    query += " ORDER BY file_path, line_number"

    with get_connection() as conn:
        rows = conn.execute(query, params).fetchall()
        return [_row_to_repo_conversation(row) for row in rows]


def update_repo_conversation_status(
    conv_uuid: str,
    status: RepoConversationStatus,
) -> bool:
    """Update a repo conversation's status."""
    with get_connection() as conn:
        cursor = conn.execute(
            """
            UPDATE repo_conversations
            SET status = ?, updated_at = CURRENT_TIMESTAMP
            WHERE uuid = ?
            """,
            (status.value, conv_uuid),
        )
        return bool(cursor.rowcount > 0)


def update_repo_conversation_anchor(
    conv_uuid: str,
    current_line_number: int | None,
    file_exists: bool = True,
) -> bool:
    """Update a repo conversation's current line number and file existence."""
    with get_connection() as conn:
        cursor = conn.execute(
            """
            UPDATE repo_conversations
            SET current_line_number = ?, file_exists = ?, updated_at = CURRENT_TIMESTAMP
            WHERE uuid = ?
            """,
            (current_line_number, file_exists, conv_uuid),
        )
        return bool(cursor.rowcount > 0)


def delete_repo_conversation(conv_uuid: str) -> bool:
    """Delete a repo conversation and all its messages."""
    with get_connection() as conn:
        cursor = conn.execute(
            "DELETE FROM repo_conversations WHERE uuid = ?",
            (conv_uuid,),
        )
        return bool(cursor.rowcount > 0)


def add_repo_conversation_message(
    conv_uuid: str,
    content: str,
    author: str = "user",
) -> str:
    """Add a message to a repo conversation and return its UUID."""
    msg_uuid = generate_uuid()
    author_id = _resolve_message_author_id(author)

    with get_connection() as conn:
        conv = conn.execute(
            "SELECT id FROM repo_conversations WHERE uuid = ?",
            (conv_uuid,),
        ).fetchone()

        if not conv:
            raise ValueError(f"Conversation {conv_uuid} not found")

        conn.execute(
            """
            INSERT INTO repo_conversation_messages (uuid, conversation_id, author_id, content)
            VALUES (?, ?, ?, ?)
            """,
            (msg_uuid, conv["id"], author_id, content),
        )

        # Update conversation timestamp
        conn.execute(
            "UPDATE repo_conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (conv["id"],),
        )

    return msg_uuid


def get_repo_conversation_messages(conv_uuid: str) -> list[RepoConversationMessage]:
    """Get all messages for a repo conversation."""
    with get_connection() as conn:
        conv = conn.execute(
            "SELECT id FROM repo_conversations WHERE uuid = ?",
            (conv_uuid,),
        ).fetchone()

        if not conv:
            return []

        rows = conn.execute(
            """
            SELECT rcm.id, rcm.uuid, rcm.conversation_id, rcm.author_id,
                   a.name AS author, a.kind AS author_kind, rcm.content, rcm.created_at
            FROM repo_conversation_messages rcm
            JOIN authors a ON a.id = rcm.author_id
            WHERE rcm.conversation_id = ? ORDER BY rcm.created_at
            """,
            (conv["id"],),
        ).fetchall()

        return [_row_to_repo_message(row) for row in rows]


def get_repo_conversation_with_messages(
    conv_uuid: str,
) -> tuple[RepoConversation, list[RepoConversationMessage]] | None:
    """Get a repo conversation with all its messages."""
    conv = get_repo_conversation(conv_uuid)
    if not conv:
        return None
    messages = get_repo_conversation_messages(conv_uuid)
    return (conv, messages)


def get_unanswered_conversations(
    repo_path: str,
) -> list[tuple[RepoConversation, list[RepoConversationMessage]]]:
    """Get active conversations where the last message is not from Claude."""
    conversations = list_repo_conversations(repo_path, status=RepoConversationStatus.ACTIVE)
    unanswered = []

    for conv in conversations:
        messages = get_repo_conversation_messages(conv.uuid)
        if messages and messages[-1].author_kind != "agent":
            unanswered.append((conv, messages))

    return unanswered


def get_unanswered_pr_comments(
    repo_path: str | None = None,
) -> list[tuple[PullRequest, Comment, list[CommentReply]]]:
    """Get PR comments where the last word - the last reply, or the comment
    itself if it has none - is not from an agent.

    Returns tuples of (PR, Comment, Replies) for comments needing a response.
    Watches ALL PRs including merged ones (users may still leave comments).
    """
    unanswered = []

    # Get all PRs (including merged - users may still comment)
    prs = list_prs(repo_path=repo_path)

    for pr in prs:
        comments_with_replies = get_comments_with_replies(pr.uuid)
        for comment, replies in comments_with_replies:
            # An agent's own comment with no replies yet is waiting on the
            # reviewer, not on Claude.
            last_word_kind = replies[-1].author_kind if replies else comment.author_kind
            if last_word_kind != "agent":
                unanswered.append((pr, comment, replies))

    return unanswered


# =============================================================================
# Author Operations
# =============================================================================


def get_setting(key: str) -> str | None:
    """Get a setting value by key, or None if unset."""
    with get_connection() as conn:
        row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
        return row["value"] if row else None


def set_setting(key: str, value: str) -> None:
    """Upsert a setting value."""
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
            """,
            (key, value),
        )


def list_authors() -> list[Author]:
    """List all registered authors, ordered by kind then name."""
    with get_connection() as conn:
        rows = conn.execute("SELECT * FROM authors ORDER BY kind, name").fetchall()
        return [_row_to_author(row) for row in rows]


def get_author_by_id(author_id: int) -> Author | None:
    """Get an author by id."""
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM authors WHERE id = ?", (author_id,)).fetchone()
        return _row_to_author(row) if row else None


def get_author_by_name(name: str) -> Author | None:
    """Get an author by name, case-insensitive."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM authors WHERE name = ? COLLATE NOCASE", (name,)
        ).fetchone()
        return _row_to_author(row) if row else None


def get_default_human_author() -> Author:
    """Get the current default human author. Raises if none is configured."""
    author_id = get_setting("default_human_author_id")
    author = get_author_by_id(int(author_id)) if author_id else None
    if not author:
        raise ValueError("No default human author configured")
    return author


def get_default_agent_author() -> Author:
    """Get the current default agent author. Raises if none is configured."""
    author_id = get_setting("default_agent_author_id")
    author = get_author_by_id(int(author_id)) if author_id else None
    if not author:
        raise ValueError("No default agent author configured")
    return author


def ensure_author(kind: str, name: str) -> Author:
    """Get the author with this name, registering it as `kind` first if it
    doesn't exist yet - how `mirror` gives each hosted-PR user an identity."""
    return get_author_by_name(name) or create_author(kind, name)


def create_author(kind: str, name: str, email: str | None = None) -> Author:
    """Create a new author. Raises ValueError on a duplicate (case-insensitive) name."""
    with get_connection() as conn:
        try:
            cursor = conn.execute(
                "INSERT INTO authors (kind, name, email) VALUES (?, ?, ?)",
                (kind, name, email),
            )
            author_id = cursor.lastrowid
        except sqlite3.IntegrityError as e:
            if "UNIQUE constraint failed" in str(e):
                raise ValueError(f'An author named "{name}" already exists') from e
            raise
        row = conn.execute("SELECT * FROM authors WHERE id = ?", (author_id,)).fetchone()
        return _row_to_author(row)


def update_author(author_id: int, name: str | None = None, email: str | None = None) -> Author:
    """Update an author's name/email. kind is never editable."""
    with get_connection() as conn:
        existing = conn.execute("SELECT * FROM authors WHERE id = ?", (author_id,)).fetchone()
        if not existing:
            raise ValueError(f"Author {author_id} not found")

        new_name = name if name is not None else existing["name"]
        new_email = email if email is not None else existing["email"]

        try:
            conn.execute(
                "UPDATE authors SET name = ?, email = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                (new_name, new_email, author_id),
            )
        except sqlite3.IntegrityError as e:
            if "UNIQUE constraint failed" in str(e):
                raise ValueError(f'An author named "{new_name}" already exists') from e
            raise

        row = conn.execute("SELECT * FROM authors WHERE id = ?", (author_id,)).fetchone()
        return _row_to_author(row)


def delete_author(author_id: int) -> None:
    """Delete an author. Raises ValueError if referenced by any reply/message
    or if it's the current default for its kind."""
    with get_connection() as conn:
        author_row = conn.execute("SELECT * FROM authors WHERE id = ?", (author_id,)).fetchone()
        if not author_row:
            raise ValueError(f"Author {author_id} not found")
        author = _row_to_author(author_row)

        reply_count = conn.execute(
            "SELECT COUNT(*) as count FROM comment_replies WHERE author_id = ?", (author_id,)
        ).fetchone()["count"]
        message_count = conn.execute(
            "SELECT COUNT(*) as count FROM repo_conversation_messages WHERE author_id = ?",
            (author_id,),
        ).fetchone()["count"]
        total_references = reply_count + message_count
        if total_references > 0:
            plural = "reply" if total_references == 1 else "replies"
            raise ValueError(
                f'Cannot delete "{author.name}" - referenced by {total_references} {plural}'
            )

        default_key = (
            "default_human_author_id" if author.kind == "human" else "default_agent_author_id"
        )
        current_default = conn.execute(
            "SELECT value FROM settings WHERE key = ?", (default_key,)
        ).fetchone()
        if current_default and current_default["value"] == str(author_id):
            raise ValueError(
                f'Cannot delete "{author.name}" - it\'s the current default {author.kind}. '
                "Set a different default first."
            )

        conn.execute("DELETE FROM authors WHERE id = ?", (author_id,))


def set_default_author(author_id: int) -> None:
    """Make this author the default for its kind."""
    author = get_author_by_id(author_id)
    if not author:
        raise ValueError(f"Author {author_id} not found")
    key = "default_human_author_id" if author.kind == "human" else "default_agent_author_id"
    set_setting(key, str(author_id))
