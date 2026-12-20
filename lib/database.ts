import fs from 'fs';
import { DatabaseSync } from 'node:sqlite';
import os from 'os';
import path from 'path';

import {
  AuthorKind,
  CommentRelocationStatus,
  CommentResolutionMode,
  CommentTargetType,
  ConversationStatus,
  LineType,
  PullRequestStatus,
  ReviewAction,
} from './enum';
import { getGitUserIdentity } from './git';

// Types
export interface PullRequest {
  id: number;
  uuid: string;
  repo_path: string;
  title: string;
  description: string;
  base_ref: string;
  head_ref: string;
  base_commit: string;
  head_commit: string;
  status: PullRequestStatus;
  created_at: string;
  updated_at: string;
}

// The JSON API's PR shape - everything but the internal numeric `id`. The
// only valid identifier for /prs/<id> and /api/prs/<id> is `uuid`; the
// numeric id is a SQLite implementation detail used for joins, and exposing
// it alongside uuid invites an API consumer to grab the wrong one.
export type PublicPullRequest = Omit<PullRequest, 'id'>;

export function toPublicPR({ id: _id, ...pr }: PullRequest): PublicPullRequest {
  return pr;
}

export interface Comment {
  id: number;
  uuid: string;
  pr_id: number;
  file_path: string;
  line_number: number;
  end_line_number: number;
  commit_sha: string | null;
  target_type: CommentTargetType;
  line_type: LineType;
  content: string;
  resolved: boolean;
  resolution_mode: CommentResolutionMode;
  // Which review action produced this comment, for a target_type
  // ReviewSummary comment - lets the UI label it "Approved" vs "Changes
  // requested" instead of assuming one or the other. NULL for every other
  // comment (a line or commit-message comment isn't tied to a review action).
  review_action: ReviewAction | null;
  anchor_content: string | null;
  anchor_context_before: string | null;
  anchor_context_after: string | null;
  status: CommentRelocationStatus;
  created_at: string;
  // The opposite side's range, when this comment spans an adjacent
  // deleted+added line pair (shift-click across the gutter from one side to
  // the other) - line_number/end_line_number stay New-side, this is Old-side.
  // NULL for an ordinary single-side comment. Not independently
  // content-anchored: relocateComments() shifts it by the same delta as the
  // primary (New-side) range rather than re-searching for it on its own blob.
  paired_line_number: number | null;
  paired_end_line_number: number | null;
  // Who wrote the comment - an agent for an AI review or `claude-reviewer
  // comment`, otherwise the reviewer. A comment with no author_id (written
  // before this column existed, or by an older CLI) reads as the human.
  author_id: number | null;
  author: string | null;
  author_kind: AuthorKind;
  // Where this comment lives on the GitHub PR it was mirrored from by
  // `claude-reviewer mirror` - NULL for one written here. Its author is then
  // a "github:<login>" author (see isMirroredAuthor).
  source_url: string | null;
  // When the text was last changed after posting (here, or `claude-reviewer
  // edit`) - NULL if never.
  edited_at: string | null;
}

// Every comment read goes through this, so author/author_kind are always
// filled in. LEFT JOIN, not JOIN: author_id is nullable - see Comment.
const REPLY_SELECT = `
  SELECT cr.id, cr.uuid, cr.comment_id, cr.author_id, a.name AS author, a.kind AS author_kind,
         cr.content, cr.source_url, cr.edited_at, cr.created_at
  FROM comment_replies cr
  JOIN authors a ON a.id = cr.author_id
`;

const COMMENT_SELECT = `
  SELECT c.*, a.name AS author, COALESCE(a.kind, '${AuthorKind.Human}') AS author_kind
  FROM comments c
  LEFT JOIN authors a ON a.id = c.author_id
`;

// Durable "this SHA used to mean that SHA" mapping for a PR, built up by
// relocateComments() on every sync. Lets a stale `?commit=<old sha>` link
// (and any comment's commit_sha) resolve to where that commit ended up after
// a rebase/amend/force-push, without walking a chain of intermediate syncs -
// see upsertCommitRelocation, which collapses chains eagerly on write.
export interface CommitRelocation {
  id: number;
  pr_id: number;
  old_sha: string;
  new_sha: string;
  created_at: string;
}

export interface Review {
  id: number;
  pr_id: number;
  action: ReviewAction;
  summary: string | null;
  /** The diff snapshot revision the review was made on; null for older reviews. */
  diff_revision: number | null;
  created_at: string;
}

export interface DiffSnapshot {
  id: number;
  pr_id: number;
  revision: number;
  diff_content: string;
  head_commit: string;
  created_at: string;
}

export interface CommentReply {
  id: number;
  uuid: string;
  comment_id: number;
  author_id: number;
  author: string;
  author_kind: AuthorKind;
  content: string;
  // See Comment.source_url.
  source_url: string | null;
  // See Comment.edited_at.
  edited_at: string | null;
  created_at: string;
}

export interface Author {
  id: number;
  kind: AuthorKind;
  name: string;
  email: string | null;
  created_at: string;
  updated_at: string;
}

// A file (optionally scoped to one specific commit's own diff) the reviewer
// has flagged as already looked at, so a later sync/visit doesn't nag them
// about it again. `commit_sha` NULL means "the cumulative/PR-wide diff for
// this file", not any one commit. `content_hash` is the patch hash of the
// file's changes in that diff, captured at mark time, so the mark stays
// current across a rebase that leaves those changes the same (see
// lib/reviewed-marks.ts). Marks made before patch hashes hold the file's blob
// hash instead. `diff` is the file's diff the mark was made on, so a mark that
// is no longer current can show what changed since; NULL for marks made
// before this column existed.
export interface ReviewedFile {
  id: number;
  pr_id: number;
  file_path: string;
  commit_sha: string | null;
  content_hash: string;
  diff: string | null;
  marked_at: string;
}

// A commit *message* the reviewer has flagged as already looked at, tracked
// separately from the files that commit touches: the wording of a message is
// its own reviewable thing, and one can be fine while the other still needs
// work. `content_hash` is a fingerprint of the message text (see
// getCommitMessageHash) rather than the commit SHA, for the same reason
// ReviewedFile stores a blob hash - a rebase that only re-SHAs the commit
// keeps the mark, a reword invalidates it. `message` is the text the mark was
// made on; NULL for marks made before this column existed.
export interface ReviewedCommitMessage {
  id: number;
  pr_id: number;
  commit_sha: string;
  content_hash: string;
  message: string | null;
  marked_at: string;
}

// Repo-level conversations (independent of PRs)
export interface RepoConversation {
  id: number;
  uuid: string;
  repo_path: string;
  file_path: string;
  line_number: number;
  anchor_content: string | null;
  anchor_context_before: string | null;
  anchor_context_after: string | null;
  anchor_commit: string | null;
  status: ConversationStatus;
  file_exists: boolean;
  current_line_number: number | null;
  created_at: string;
  updated_at: string;
}

export interface RepoConversationMessage {
  id: number;
  uuid: string;
  conversation_id: number;
  author_id: number;
  author: string;
  author_kind: AuthorKind;
  content: string;
  created_at: string;
}

export interface RepoConversationWithMessages {
  conversation: RepoConversation;
  messages: RepoConversationMessage[];
  message_count: number;
}

// Database path - shared by the CLI and the web app.
// Resolved lazily (not as a module-level const) because ESM import hoisting
// means any code that sets process.env.DATABASE_DIR/DATABASE_PATH before an
// `import ... from './database'` statement runs AFTER this module's top-level
// code has already executed - a frozen top-level const would permanently miss
// that override and silently fall back to the real ~/.claude-reviewer path.
function getDbDir(): string {
  return process.env.DATABASE_DIR || path.join(os.homedir(), '.claude-reviewer');
}

function getDbPath(): string {
  return process.env.DATABASE_PATH || path.join(getDbDir(), 'data.db');
}

// Database instance with modification tracking
let db: DatabaseSync | null = null;
let dbMtime: number = 0;

/**
 * Get database connection, automatically reconnecting if the file was modified
 * by an external process (e.g., the CLI).
 */
export function getDatabase(): DatabaseSync {
  // Ensure directory exists
  fs.mkdirSync(/*turbopackIgnore: true*/ getDbDir(), { recursive: true });

  // Check if database file was modified externally
  let currentMtime = 0;
  try {
    const stats = fs.statSync(/*turbopackIgnore: true*/ getDbPath());
    currentMtime = stats.mtimeMs;
  } catch {
    // File doesn't exist yet, will be created
  }

  // Reconnect if file was modified or no connection exists
  if (!db || (currentMtime > 0 && currentMtime !== dbMtime)) {
    if (db) {
      try {
        db.close();
      } catch {
        // Ignore close errors
      }
    }

    db = new DatabaseSync(getDbPath());
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('PRAGMA busy_timeout = 5000');

    // Initialize schema if needed
    initSchema(db);

    dbMtime = currentMtime || Date.now();
  }

  return db;
}

/**
 * Checkpoint WAL to ensure data is written to main db file.
 * This prevents corruption when the CLI reads the database.
 */
function checkpoint(): void {
  if (db) {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  }
}

/**
 * Run `fn` in a transaction: commit if it returns, roll back if it throws.
 * Inside another transaction it uses a savepoint, so a rollback undoes only
 * `fn`'s changes.
 */
function runTransaction<T>(db: DatabaseSync, fn: () => T): T {
  const nested = db.isTransaction;
  db.exec(nested ? 'SAVEPOINT nested' : 'BEGIN');
  try {
    const result = fn();
    db.exec(nested ? 'RELEASE nested' : 'COMMIT');
    return result;
  } catch (error) {
    db.exec(nested ? 'ROLLBACK TO nested; RELEASE nested' : 'ROLLBACK');
    throw error;
  }
}

function initSchema(db: DatabaseSync): void {
  rebuildReplyTablesIfPreAuthors(db);

  db.exec(`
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
    -- relocateComments() on every sync. See CommitRelocation above.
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

    CREATE INDEX IF NOT EXISTS idx_rcm_conversation ON repo_conversation_messages(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_rcm_uuid ON repo_conversation_messages(uuid);

    -- Files (optionally scoped to one commit) flagged as already reviewed.
    -- Two partial unique indexes instead of one UNIQUE(...) constraint,
    -- because SQLite treats every NULL as distinct for uniqueness purposes -
    -- a plain UNIQUE(pr_id, file_path, commit_sha) would let duplicate
    -- cumulative (commit_sha IS NULL) rows pile up for the same file.
    CREATE TABLE IF NOT EXISTS reviewed_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pr_id INTEGER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
        file_path TEXT NOT NULL,
        commit_sha TEXT,
        content_hash TEXT NOT NULL,
        diff TEXT,
        marked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_reviewed_files_pr ON reviewed_files(pr_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_reviewed_files_cumulative
        ON reviewed_files(pr_id, file_path) WHERE commit_sha IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_reviewed_files_commit
        ON reviewed_files(pr_id, file_path, commit_sha) WHERE commit_sha IS NOT NULL;

    -- Commit messages flagged as already reviewed. Deliberately not a row in
    -- reviewed_files under some sentinel path: a message always belongs to
    -- exactly one commit (hence commit_sha NOT NULL, and a plain UNIQUE
    -- rather than the partial indexes above), and its content_hash is a hash
    -- of message text, not a git blob hash, so nothing that reads
    -- reviewed_files could treat the two interchangeably anyway.
    CREATE TABLE IF NOT EXISTS reviewed_commit_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pr_id INTEGER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
        commit_sha TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        message TEXT,
        marked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(pr_id, commit_sha)
    );

    CREATE INDEX IF NOT EXISTS idx_reviewed_commit_messages_pr
        ON reviewed_commit_messages(pr_id);

    -- Changes in a file's diff marked reviewed one at a time (see
    -- lib/diff-changes.ts). Not scoped to a commit: a change marked in one
    -- view counts in every view that has the same change. A reviewed_files
    -- mark's diff covers its changes too, so a file mark adds no rows here.
    CREATE TABLE IF NOT EXISTS reviewed_changes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pr_id INTEGER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
        file_path TEXT NOT NULL,
        change TEXT NOT NULL,
        marked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(pr_id, file_path, change)
    );
  `);

  seedAuthors(db);
  migrateCommentsEndLine(db);
  migrateCommentsCommitSha(db);
  migrateCommentsTargetType(db);
  migrateCommentsAnchor(db);
  migrateCommentsStatus(db);
  migrateCommentsPairedRange(db);
  migrateCommentsResolutionMode(db);
  migrateCommentsReviewAction(db);
  migrateCommentsAuthor(db);
  migrateSourceUrl(db);
  migrateEditedAt(db);
  migrateReviewsDiffRevision(db);
  migrateReviewedMarkText(db);
}

// A database created before the authors table existed has comment_replies/
// repo_conversation_messages in the old author-TEXT-column shape. Rather than
// backfill (existing reply data is not preserved - see the design spec),
// drop and let the CREATE TABLE IF NOT EXISTS block below recreate both
// tables in the new author_id-based shape.
function rebuildReplyTablesIfPreAuthors(db: DatabaseSync): void {
  const authorsExists = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'authors'`)
    .get();
  if (!authorsExists) {
    db.exec('DROP TABLE IF EXISTS comment_replies');
    db.exec('DROP TABLE IF EXISTS repo_conversation_messages');
  }
}

// Seeds the one-time default agent ('claude') and default human (from git
// config, if available) rows, plus the settings pointers to them. Guarded so
// it only inserts rows/pointers that don't exist yet - safe to call on every
// getDatabase() reconnect.
function seedAuthors(db: DatabaseSync): void {
  let agent = db.prepare(`SELECT id FROM authors WHERE kind = 'agent'`).get() as
    | { id: number }
    | undefined;
  if (!agent) {
    const result = db.prepare(`INSERT INTO authors (kind, name) VALUES ('agent', 'claude')`).run();
    agent = { id: result.lastInsertRowid as number };
  }

  let human = db.prepare(`SELECT id FROM authors WHERE kind = 'human'`).get() as
    | { id: number }
    | undefined;
  if (!human) {
    const identity = getGitUserIdentity();
    const result = db
      .prepare(`INSERT INTO authors (kind, name, email) VALUES ('human', ?, ?)`)
      .run(identity.name || 'reviewer', identity.email);
    human = { id: result.lastInsertRowid as number };
  }

  const hasDefaultAgent = db
    .prepare(`SELECT 1 FROM settings WHERE key = 'default_agent_author_id'`)
    .get();
  if (!hasDefaultAgent) {
    db.prepare(`INSERT INTO settings (key, value) VALUES ('default_agent_author_id', ?)`).run(
      String(agent.id),
    );
  }

  const hasDefaultHuman = db
    .prepare(`SELECT 1 FROM settings WHERE key = 'default_human_author_id'`)
    .get();
  if (!hasDefaultHuman) {
    db.prepare(`INSERT INTO settings (key, value) VALUES ('default_human_author_id', ?)`).run(
      String(human.id),
    );
  }
}

// Backfills end_line_number for databases created before multi-line comments
// existed. Runs on every getDatabase() reconnect, so it must stay cheap and
// idempotent, not just run-once-guarded.
function migrateCommentsEndLine(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(comments)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'end_line_number')) {
    try {
      db.exec('ALTER TABLE comments ADD COLUMN end_line_number INTEGER');
    } catch (e) {
      // A concurrent process (the CLI, or another reconnect) may have
      // added the column between the check above and this ALTER.
      if (!(e instanceof Error) || !/duplicate column/i.test(e.message)) throw e;
    }
  }
  db.exec('UPDATE comments SET end_line_number = line_number WHERE end_line_number IS NULL');
  checkpoint();
}

// Adds commit_sha for databases created before commit-by-commit review existed.
// NULL means "scoped to the cumulative view" - correct for every pre-existing
// comment, so unlike migrateCommentsEndLine, no backfill is needed.
function migrateCommentsCommitSha(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(comments)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'commit_sha')) {
    try {
      db.exec('ALTER TABLE comments ADD COLUMN commit_sha TEXT');
    } catch (e) {
      // A concurrent process (the CLI, or another reconnect) may have
      // added the column between the check above and this ALTER.
      if (!(e instanceof Error) || !/duplicate column/i.test(e.message)) throw e;
    }
  }
  checkpoint();
}

// Adds target_type for databases created before commit-message review existed.
// DEFAULT 'line' backfills every existing row correctly - every pre-existing
// comment is, in fact, a line comment.
function migrateCommentsTargetType(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(comments)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'target_type')) {
    try {
      db.exec("ALTER TABLE comments ADD COLUMN target_type TEXT NOT NULL DEFAULT 'line'");
    } catch (e) {
      // A concurrent process (the CLI, or another reconnect) may have
      // added the column between the check above and this ALTER.
      if (!(e instanceof Error) || !/duplicate column/i.test(e.message)) throw e;
    }
  }
  checkpoint();
}

// Adds the content-anchor columns for databases created before comment
// relocation existed. NULL on every pre-existing row - relocateComments()
// treats a NULL anchor as "can't content-relocate this one" and falls back to
// commit_sha-only relocation for it.
function migrateCommentsAnchor(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(comments)').all() as Array<{ name: string }>;
  for (const column of ['anchor_content', 'anchor_context_before', 'anchor_context_after']) {
    if (!columns.some((c) => c.name === column)) {
      try {
        db.exec(`ALTER TABLE comments ADD COLUMN ${column} TEXT`);
      } catch (e) {
        // A concurrent process (the CLI, or another reconnect) may have
        // added the column between the check above and this ALTER.
        if (!(e instanceof Error) || !/duplicate column/i.test(e.message)) throw e;
      }
    }
  }
  checkpoint();
}

// Adds review_action for databases created before an Approve review's
// summary was mirrored into a comment too. NULL is correct for every
// pre-existing row - a NULL review_action just means "not a review-summary
// comment," true of everything created before this column existed.
// The diff snapshot revision a review was made on, so the diff an approval
// covered can be compared with the PR's current diff. NULL for reviews made
// before this column existed: getApprovedSnapshot falls back to the review's
// time for those.
function migrateReviewsDiffRevision(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(reviews)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'diff_revision')) {
    try {
      db.exec('ALTER TABLE reviews ADD COLUMN diff_revision INTEGER');
    } catch (e) {
      // A concurrent process (the CLI, or another reconnect) may have
      // added the column between the check above and this ALTER.
      if (!(e instanceof Error) || !/duplicate column/i.test(e.message)) throw e;
    }
  }
  checkpoint();
}

// What a reviewed mark was made on: the file's diff, or the commit message.
// NULL for marks made before these columns existed.
function migrateReviewedMarkText(db: DatabaseSync): void {
  for (const [table, column] of [
    ['reviewed_files', 'diff'],
    ['reviewed_commit_messages', 'message'],
  ]) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (columns.some((c) => c.name === column)) continue;
    try {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
    } catch (e) {
      // A concurrent process may have added the column since the check.
      if (!(e instanceof Error) || !/duplicate column/i.test(e.message)) throw e;
    }
  }
  checkpoint();
}

function migrateCommentsReviewAction(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(comments)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'review_action')) {
    try {
      db.exec('ALTER TABLE comments ADD COLUMN review_action TEXT');
    } catch (e) {
      // A concurrent process (the CLI, or another reconnect) may have
      // added the column between the check above and this ALTER.
      if (!(e instanceof Error) || !/duplicate column/i.test(e.message)) throw e;
    }
  }
  checkpoint();
}

// Adds author_id for databases created before a comment could be written by
// an agent. Left NULL on every pre-existing row rather than backfilled, which
// reads as the human (see Comment.author_id) - true of nearly all of them.
function migrateCommentsAuthor(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(comments)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'author_id')) {
    try {
      db.exec('ALTER TABLE comments ADD COLUMN author_id INTEGER REFERENCES authors(id)');
    } catch (e) {
      // A concurrent process (the CLI, or another reconnect) may have
      // added the column between the check above and this ALTER.
      if (!(e instanceof Error) || !/duplicate column/i.test(e.message)) throw e;
    }
  }
  checkpoint();
}

// Adds source_url to comments and comment_replies for databases created before
// comments could be mirrored from a GitHub PR (`claude-reviewer mirror`). NULL
// - a comment written here has no source elsewhere.
function migrateSourceUrl(db: DatabaseSync): void {
  for (const table of ['comments', 'comment_replies']) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!columns.some((c) => c.name === 'source_url')) {
      try {
        db.exec(`ALTER TABLE ${table} ADD COLUMN source_url TEXT`);
      } catch (e) {
        // A concurrent process (the CLI, or another reconnect) may have
        // added the column between the check above and this ALTER.
        if (!(e instanceof Error) || !/duplicate column/i.test(e.message)) throw e;
      }
    }
  }
  checkpoint();
}

// Adds edited_at to comments and comment_replies for databases created before
// their text could be changed after posting. NULL - never edited.
function migrateEditedAt(db: DatabaseSync): void {
  for (const table of ['comments', 'comment_replies']) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!columns.some((c) => c.name === 'edited_at')) {
      try {
        db.exec(`ALTER TABLE ${table} ADD COLUMN edited_at TIMESTAMP`);
      } catch (e) {
        // A concurrent process (the CLI, or another reconnect) may have
        // added the column between the check above and this ALTER.
        if (!(e instanceof Error) || !/duplicate column/i.test(e.message)) throw e;
      }
    }
  }
  checkpoint();
}

// Adds status for databases created before comment relocation existed.
// DEFAULT 'active' is correct for every pre-existing row.
function migrateCommentsStatus(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(comments)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'status')) {
    try {
      db.exec("ALTER TABLE comments ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
    } catch (e) {
      // A concurrent process (the CLI, or another reconnect) may have
      // added the column between the check above and this ALTER.
      if (!(e instanceof Error) || !/duplicate column/i.test(e.message)) throw e;
    }
  }
  checkpoint();
}

// Adds the opposite-side range for databases created before cross-side
// (deleted+added adjacent pair) comments existed. NULL on every pre-existing
// row - every pre-existing comment is, in fact, single-sided.
function migrateCommentsPairedRange(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(comments)').all() as Array<{ name: string }>;
  const existing = new Set(columns.map((c) => c.name));
  for (const column of ['paired_line_number', 'paired_end_line_number']) {
    if (!existing.has(column)) {
      try {
        db.exec(`ALTER TABLE comments ADD COLUMN ${column} INTEGER`);
      } catch (e) {
        // A concurrent process (the CLI, or another reconnect) may have
        // added the column between the check above and this ALTER.
        if (!(e instanceof Error) || !/duplicate column/i.test(e.message)) throw e;
      }
    }
  }
  checkpoint();
}

// Adds resolution_mode for databases created before per-comment resolution
// mode existed. DEFAULT 'fix' matches the implicit behavior every
// pre-existing comment already got: Claude just implemented it.
function migrateCommentsResolutionMode(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(comments)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'resolution_mode')) {
    try {
      db.exec("ALTER TABLE comments ADD COLUMN resolution_mode TEXT NOT NULL DEFAULT 'fix'");
    } catch (e) {
      // A concurrent process (the CLI, or another reconnect) may have
      // added the column between the check above and this ALTER.
      if (!(e instanceof Error) || !/duplicate column/i.test(e.message)) throw e;
    }
  }
  checkpoint();
}

// Generate short UUID
function generateUuid(): string {
  return Math.random().toString(36).substring(2, 10);
}

// =============================================================================
// Pull Request Operations
// =============================================================================

export function createPR(
  repoPath: string,
  title: string,
  baseRef: string,
  headRef: string,
  baseCommit: string,
  headCommit: string,
  diff: string,
  description: string = '',
): string {
  const db = getDatabase();
  const uuid = generateUuid();

  const insertPR = db.prepare(`
    INSERT INTO pull_requests
    (uuid, repo_path, title, description, base_ref, head_ref, base_commit, head_commit)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertDiff = db.prepare(`
    INSERT INTO diff_snapshots (pr_id, revision, diff_content, head_commit)
    VALUES (?, 1, ?, ?)
  `);

  runTransaction(db, () => {
    const result = insertPR.run(
      uuid,
      repoPath,
      title,
      description,
      baseRef,
      headRef,
      baseCommit,
      headCommit,
    );
    insertDiff.run(result.lastInsertRowid, diff, headCommit);
  });
  checkpoint();
  return uuid;
}

export function getPRByUuid(uuid: string): PullRequest | null {
  const db = getDatabase();
  const row = db.prepare('SELECT * FROM pull_requests WHERE uuid = ?').get(uuid);
  return (row as PullRequest | undefined) ?? null;
}

export function getPRById(id: number): PullRequest | null {
  const db = getDatabase();
  const row = db.prepare('SELECT * FROM pull_requests WHERE id = ?').get(id);
  return (row as PullRequest | undefined) ?? null;
}

export function listPRs(
  options: {
    repoPath?: string;
    // Only PRs whose repo_path is one of these; an empty list matches none.
    repoPaths?: string[];
    status?: string;
    limit?: number;
    openOnly?: boolean;
  } = {},
): PullRequest[] {
  const db = getDatabase();
  const { repoPath, repoPaths, status, limit = 50, openOnly = false } = options;

  let query = 'SELECT * FROM pull_requests WHERE 1=1';
  const params: (string | number)[] = [];

  if (repoPath) {
    query += ' AND repo_path = ?';
    params.push(repoPath);
  }

  if (repoPaths) {
    if (repoPaths.length === 0) return [];
    query += ` AND repo_path IN (${repoPaths.map(() => '?').join(',')})`;
    params.push(...repoPaths);
  }

  if (status) {
    query += ' AND status = ?';
    params.push(status);
  } else if (openOnly) {
    // The web UI's "Default" filter hides merged and closed PRs; they stay
    // reachable through the "Merged" and "Closed" filters, which set `status`
    // above. `status` takes precedence, so `openOnly` is used only when no
    // status is given.
    query += ' AND status NOT IN (?, ?)';
    params.push(PullRequestStatus.Merged, PullRequestStatus.Closed);
  }

  query += ' ORDER BY updated_at DESC LIMIT ?';
  params.push(limit);

  return db.prepare(query).all(...params) as unknown as PullRequest[];
}

// Every distinct repo_path of a PR, for grouping into projects.
export function listRepoPaths(): string[] {
  const db = getDatabase();
  const rows = db.prepare('SELECT DISTINCT repo_path FROM pull_requests').all() as {
    repo_path: string;
  }[];
  return rows.map((row) => row.repo_path);
}

// Unresolved comment count per PR id, for the list page - one query for the
// whole page rather than one per row. Counts the same thing as the PR page's
// Conversation tab badge (every comment with resolved = 0). A PR with none
// has no entry; callers default to 0.
export function getUnresolvedCommentCounts(prIds: number[]): Map<number, number> {
  if (prIds.length === 0) return new Map();
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT pr_id, COUNT(*) AS count FROM comments
       WHERE resolved = 0 AND pr_id IN (${prIds.map(() => '?').join(',')})
       GROUP BY pr_id`,
    )
    .all(...prIds) as { pr_id: number; count: number }[];
  return new Map(rows.map((r) => [r.pr_id, r.count]));
}

export type LinkedPR = { uuid: string; title: string; status: PullRequestStatus };

// A comment or a reply, with the thread it belongs to: a reply's link opens
// its comment's thread.
export type LinkedComment = {
  uuid: string;
  pr_uuid: string;
  thread_uuid: string;
  commit_sha: string | null;
  file_path: string;
  content: string;
};

// The PRs, comments and replies whose uuid is in `uuids`, for linking the
// ones whose ids appear in a PR's description, comments and replies.
export function getLinkedRefs(uuids: string[]): { prs: LinkedPR[]; comments: LinkedComment[] } {
  if (uuids.length === 0) return { prs: [], comments: [] };
  const db = getDatabase();
  const placeholders = uuids.map(() => '?').join(',');
  const prs = db
    .prepare(`SELECT uuid, title, status FROM pull_requests WHERE uuid IN (${placeholders})`)
    .all(...uuids) as LinkedPR[];
  const comments = db
    .prepare(
      `SELECT c.uuid, p.uuid AS pr_uuid, c.uuid AS thread_uuid, c.commit_sha, c.file_path, c.content
       FROM comments c JOIN pull_requests p ON p.id = c.pr_id
       WHERE c.uuid IN (${placeholders})
       UNION ALL
       SELECT r.uuid, p.uuid, c.uuid, c.commit_sha, c.file_path, r.content
       FROM comment_replies r
       JOIN comments c ON c.id = r.comment_id
       JOIN pull_requests p ON p.id = c.pr_id
       WHERE r.uuid IN (${placeholders})`,
    )
    .all(...uuids, ...uuids) as LinkedComment[];
  return { prs, comments };
}

// Every open (pending, approved or changes_requested) PR in a repo, oldest
// first - the input lib/stack.ts derives stacks from, mirroring the CLI's
// db.list_open_prs().
export function listOpenPRs(repoPath: string): PullRequest[] {
  const db = getDatabase();
  return db
    .prepare(
      `SELECT * FROM pull_requests
       WHERE repo_path = ? AND status IN (?, ?, ?)
       ORDER BY created_at, id`,
    )
    .all(
      repoPath,
      PullRequestStatus.Pending,
      PullRequestStatus.Approved,
      PullRequestStatus.ChangesRequested,
    ) as unknown as PullRequest[];
}

// Point a PR at a new base branch - used when the PR it was stacked on is
// closed (lib/close-pr.ts). Doesn't touch the diff; re-diff it afterwards (lib/pr-sync.ts).
export function updatePRBaseRef(uuid: string, baseRef: string): boolean {
  const db = getDatabase();
  const result = db
    .prepare('UPDATE pull_requests SET base_ref = ?, updated_at = CURRENT_TIMESTAMP WHERE uuid = ?')
    .run(baseRef, uuid);
  checkpoint();
  return result.changes > 0;
}

// Replace a PR's description - the web UI's equivalent of the CLI's
// `update --description`. An empty string clears it.
export function updatePRDescription(uuid: string, description: string): boolean {
  const db = getDatabase();
  const result = db
    .prepare(
      'UPDATE pull_requests SET description = ?, updated_at = CURRENT_TIMESTAMP WHERE uuid = ?',
    )
    .run(description, uuid);
  checkpoint();
  return result.changes > 0;
}

export interface PRMetadataUpdate {
  title?: string;
  description?: string;
  base_ref?: string;
  head_ref?: string;
  repo_path?: string;
}

/**
 * Update the fields of `update` that are set, leaving the others unchanged.
 * An empty string is a value: `description: ''` clears the description.
 * Changes only the pull_requests row; after changing base_ref, head_ref or
 * repo_path, call updatePRDiff() to re-diff the PR.
 */
export function updatePRMetadata(uuid: string, update: PRMetadataUpdate): boolean {
  const columns = (['title', 'description', 'base_ref', 'head_ref', 'repo_path'] as const).filter(
    (column) => update[column] !== undefined,
  );
  if (columns.length === 0) return false;
  const db = getDatabase();
  const result = db
    .prepare(`
    UPDATE pull_requests
    SET ${columns.map((column) => `${column} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP
    WHERE uuid = ?
  `)
    .run(...columns.map((column) => update[column] ?? null), uuid);
  checkpoint();
  return result.changes > 0;
}

export function updatePRStatus(uuid: string, status: PullRequest['status']): boolean {
  const db = getDatabase();
  const result = db
    .prepare(`
    UPDATE pull_requests
    SET status = ?, updated_at = CURRENT_TIMESTAMP
    WHERE uuid = ?
  `)
    .run(status, uuid);
  checkpoint();
  return result.changes > 0;
}

/**
 * Delete a PR and everything hanging off it (diff snapshots, comments and
 * their replies, reviews, commit relocations), matching the CLI's
 * `claude-reviewer delete`. The children go via `ON DELETE CASCADE` on their
 * `pr_id` foreign keys, which the `foreign_keys = ON` pragma in getDatabase()
 * is what actually enforces - without it this would silently orphan them.
 *
 * Touches only the database, deliberately: this is the escape hatch for a PR
 * whose repo path no longer exists, so it must not depend on git.
 */
export function deletePR(uuid: string): boolean {
  const db = getDatabase();
  const result = db.prepare('DELETE FROM pull_requests WHERE uuid = ?').run(uuid);
  checkpoint();
  return result.changes > 0;
}

export function getLatestDiff(uuid: string): string | null {
  const db = getDatabase();
  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(uuid) as
    | { id: number }
    | undefined;
  if (!pr) return null;

  const row = db
    .prepare(`
    SELECT diff_content FROM diff_snapshots
    WHERE pr_id = ? ORDER BY revision DESC LIMIT 1
  `)
    .get(pr.id) as { diff_content: string } | undefined;

  return row?.diff_content || null;
}

export interface UpdatePRDiffResult {
  revision: number;
  // The base/head commits pull_requests held just before this call
  // overwrote them - callers pass these into relocateComments() alongside
  // the new commits to re-anchor anything keyed to the old SHAs.
  oldBaseCommit: string;
  oldHeadCommit: string;
}

export function updatePRDiff(
  uuid: string,
  diff: string,
  headCommit: string,
  baseCommit: string,
): UpdatePRDiffResult {
  const db = getDatabase();

  const pr = db
    .prepare('SELECT id, base_commit, head_commit FROM pull_requests WHERE uuid = ?')
    .get(uuid) as { id: number; base_commit: string; head_commit: string } | undefined;
  if (!pr) throw new Error(`PR ${uuid} not found`);

  const maxRev = db
    .prepare('SELECT MAX(revision) as max_rev FROM diff_snapshots WHERE pr_id = ?')
    .get(pr.id) as { max_rev: number | null };

  const newRevision = (maxRev?.max_rev || 0) + 1;

  runTransaction(db, () => {
    db.prepare(`
      INSERT INTO diff_snapshots (pr_id, revision, diff_content, head_commit)
      VALUES (?, ?, ?, ?)
    `).run(pr.id, newRevision, diff, headCommit);

    db.prepare(`
      UPDATE pull_requests
      SET head_commit = ?, base_commit = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(headCommit, baseCommit, pr.id);
  });
  checkpoint();
  return { revision: newRevision, oldBaseCommit: pr.base_commit, oldHeadCommit: pr.head_commit };
}

// =============================================================================
// Comment Operations
// =============================================================================

export interface CommentAnchor {
  content: string;
  contextBefore: string;
  contextAfter: string;
}

export interface AddCommentOptions {
  /** Overrides authorKind's default author. */
  authorId?: number;
  /** See Comment.source_url. */
  sourceUrl?: string | null;
  /** Orphaned for a mirrored comment whose line is not in this PR's diff. */
  status?: CommentRelocationStatus;
}

export function addComment(
  prUuid: string,
  filePath: string,
  lineNumber: number,
  content: string,
  lineType: LineType = LineType.New,
  endLineNumber: number = lineNumber,
  commitSha: string | null = null,
  targetType: CommentTargetType = CommentTargetType.Line,
  anchor: CommentAnchor | null = null,
  pairedLineNumber: number | null = null,
  pairedEndLineNumber: number | null = null,
  resolutionMode: CommentResolutionMode = CommentResolutionMode.Fix,
  reviewAction: ReviewAction | null = null,
  authorKind: AuthorKind = AuthorKind.Human,
  options: AddCommentOptions = {},
): string {
  // Resolved before getDatabase() - see createRepoConversation for why.
  const authorId =
    options.authorId ??
    (authorKind === AuthorKind.Agent ? getDefaultAgentAuthor() : getDefaultHumanAuthor()).id;
  const db = getDatabase();
  const commentUuid = generateUuid();

  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) throw new Error(`PR ${prUuid} not found`);

  runTransaction(db, () => {
    db.prepare(`
      INSERT INTO comments (
        uuid, pr_id, file_path, line_number, end_line_number, commit_sha, target_type, line_type,
        content, anchor_content, anchor_context_before, anchor_context_after,
        paired_line_number, paired_end_line_number, resolution_mode, review_action, author_id,
        source_url, status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      commentUuid,
      pr.id,
      filePath,
      lineNumber,
      endLineNumber,
      commitSha,
      targetType,
      lineType,
      content,
      anchor?.content ?? null,
      anchor?.contextBefore ?? null,
      anchor?.contextAfter ?? null,
      pairedLineNumber,
      pairedEndLineNumber,
      resolutionMode,
      reviewAction,
      authorId,
      options.sourceUrl ?? null,
      options.status ?? CommentRelocationStatus.Active,
    );

    db.prepare('UPDATE pull_requests SET updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(pr.id);
  });
  checkpoint();
  return commentUuid;
}

export function getComments(
  prUuid: string,
  options: { unresolvedOnly?: boolean; filePath?: string } = {},
): Comment[] {
  const db = getDatabase();
  const { unresolvedOnly, filePath } = options;

  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) return [];

  let query = `${COMMENT_SELECT} WHERE c.pr_id = ?`;
  const params: (number | string)[] = [pr.id];

  if (unresolvedOnly) {
    query += ' AND c.resolved = FALSE';
  }

  if (filePath) {
    query += ' AND c.file_path = ?';
    params.push(filePath);
  }

  query += ' ORDER BY c.file_path, c.line_number';

  return db.prepare(query).all(...params) as unknown as Comment[];
}

export function resolveComment(commentUuid: string, resolved: boolean = true): boolean {
  const db = getDatabase();
  const result = db
    .prepare('UPDATE comments SET resolved = ? WHERE uuid = ?')
    .run(resolved ? 1 : 0, commentUuid);
  checkpoint();
  return result.changes > 0;
}

// Replaces a comment's text and, when given, its resolution mode.
export function updateCommentContent(
  commentUuid: string,
  content: string,
  resolutionMode?: CommentResolutionMode,
): boolean {
  const db = getDatabase();
  const result = db
    .prepare(
      `UPDATE comments SET content = ?, resolution_mode = COALESCE(?, resolution_mode),
         edited_at = CURRENT_TIMESTAMP WHERE uuid = ?`,
    )
    .run(content, resolutionMode ?? null, commentUuid);
  checkpoint();
  return result.changes > 0;
}

export function deleteComment(commentUuid: string): boolean {
  const db = getDatabase();
  const result = db.prepare('DELETE FROM comments WHERE uuid = ?').run(commentUuid);
  checkpoint();
  return result.changes > 0;
}

// A relocated comment's new coordinates, computed by relocateComments() and
// applied here in one shot. Always the full set of columns (not a partial
// update) - the caller always resolves a definite value (even "unchanged")
// for each, so there's no ambiguity about which fields a given call touches.
export interface CommentRelocationUpdate {
  commentId: number;
  commitSha: string | null;
  filePath: string;
  lineNumber: number;
  endLineNumber: number;
  status: CommentRelocationStatus;
  pairedLineNumber: number | null;
  pairedEndLineNumber: number | null;
}

export function applyCommentRelocations(relocations: CommentRelocationUpdate[]): void {
  if (relocations.length === 0) return;
  const db = getDatabase();

  runTransaction(db, () => {
    for (const r of relocations) {
      db.prepare(`
        UPDATE comments
        SET commit_sha = ?, file_path = ?, line_number = ?, end_line_number = ?, status = ?,
            paired_line_number = ?, paired_end_line_number = ?
        WHERE id = ?
      `).run(
        r.commitSha,
        r.filePath,
        r.lineNumber,
        r.endLineNumber,
        r.status,
        r.pairedLineNumber,
        r.pairedEndLineNumber,
        r.commentId,
      );
    }
  });
  checkpoint();
}

// Upserts an old-SHA -> new-SHA mapping for a PR, collapsing chains eagerly:
// any existing row whose new_sha *was* oldSha (from an earlier sync) is
// rewritten to point straight at newSha, so a link from several syncs ago
// still resolves in a single indexed lookup (see lookupCommitRelocation)
// instead of needing to walk a chain.
export function upsertCommitRelocation(prUuid: string, oldSha: string, newSha: string): void {
  const db = getDatabase();

  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) throw new Error(`PR ${prUuid} not found`);

  runTransaction(db, () => {
    db.prepare(`
      UPDATE commit_relocations SET new_sha = ? WHERE pr_id = ? AND new_sha = ?
    `).run(newSha, pr.id, oldSha);

    db.prepare(`
      INSERT INTO commit_relocations (pr_id, old_sha, new_sha)
      VALUES (?, ?, ?)
      ON CONFLICT(pr_id, old_sha) DO UPDATE SET new_sha = excluded.new_sha
    `).run(pr.id, oldSha, newSha);
  });
  checkpoint();
}

// Resolves a historical SHA (from a stale `?commit=` link, or a comment's
// commit_sha) to whatever it currently maps to, if this PR has ever seen a
// sync that rewrote it. Null means either the SHA is still current or was
// never part of this PR - the caller can't distinguish those from this alone.
export function lookupCommitRelocation(prUuid: string, oldSha: string): string | null {
  const db = getDatabase();

  const row = db
    .prepare(`
    SELECT cr.new_sha as new_sha
    FROM commit_relocations cr
    JOIN pull_requests pr ON pr.id = cr.pr_id
    WHERE pr.uuid = ? AND cr.old_sha = ?
  `)
    .get(prUuid, oldSha) as { new_sha: string } | undefined;

  return row?.new_sha ?? null;
}

// The commit each of `shas` (full or abbreviated) of a rewritten commit
// became, when that is one of `current`, the PR's commits. A SHA that
// abbreviates more than one rewritten commit is left out. One lookup is
// enough: upsertCommitRelocation collapses chains.
export function resolveRelocatedCommits(
  prUuid: string,
  shas: string[],
  current: Set<string>,
): Record<string, string> {
  if (shas.length === 0) return {};
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT cr.old_sha, cr.new_sha FROM commit_relocations cr
       JOIN pull_requests pr ON pr.id = cr.pr_id
       WHERE pr.uuid = ?`,
    )
    .all(prUuid) as { old_sha: string; new_sha: string }[];
  const resolved: Record<string, string> = {};
  for (const sha of shas) {
    const matches = rows.filter((r) => r.old_sha.startsWith(sha));
    if (matches.length === 1 && current.has(matches[0].new_sha)) {
      resolved[sha] = matches[0].new_sha;
    }
  }
  return resolved;
}

// =============================================================================
// Review Operations
// =============================================================================

export function submitReview(
  prUuid: string,
  action: typeof ReviewAction.Approve | typeof ReviewAction.RequestChanges,
  summary?: string,
): boolean {
  const db = getDatabase();

  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) throw new Error(`PR ${prUuid} not found`);

  const newStatus =
    action === ReviewAction.Approve
      ? PullRequestStatus.Approved
      : PullRequestStatus.ChangesRequested;

  runTransaction(db, () => {
    db.prepare(`
      INSERT INTO reviews (pr_id, action, summary, diff_revision)
      VALUES (?, ?, ?, (SELECT MAX(revision) FROM diff_snapshots WHERE pr_id = ?))
    `).run(pr.id, action, summary || null, pr.id);

    db.prepare(`
      UPDATE pull_requests
      SET status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(newStatus, pr.id);
  });
  checkpoint();
  return true;
}

export function getReviews(prUuid: string): Review[] {
  const db = getDatabase();

  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) return [];

  return db
    .prepare(`
    SELECT * FROM reviews WHERE pr_id = ? ORDER BY created_at DESC
  `)
    .all(pr.id) as unknown as Review[];
}

/** The newest review of a PR, or null when it has none. */
export function getLatestReview(prUuid: string): Review | null {
  const row = getDatabase()
    .prepare(`
    SELECT r.* FROM reviews r JOIN pull_requests p ON p.id = r.pr_id
    WHERE p.uuid = ? ORDER BY r.created_at DESC, r.id DESC LIMIT 1
  `)
    .get(prUuid) as unknown as Review | undefined;
  return row ?? null;
}

/**
 * The diff snapshot `review` was made on: its recorded revision, or for a
 * review made before revisions were recorded, the newest snapshot taken no
 * later than the review.
 */
export function getReviewedSnapshot(
  prUuid: string,
  review: Review,
): { revision: number; diff_content: string } | null {
  const row = getDatabase()
    .prepare(`
    SELECT d.revision, d.diff_content FROM diff_snapshots d
    JOIN pull_requests p ON p.id = d.pr_id
    WHERE p.uuid = ? AND (CASE WHEN ? IS NULL THEN d.created_at <= ? ELSE d.revision = ? END)
    ORDER BY d.revision DESC LIMIT 1
  `)
    .get(prUuid, review.diff_revision, review.created_at, review.diff_revision) as
    | { revision: number; diff_content: string }
    | undefined;
  return row ?? null;
}

/** The newest diff snapshot of a PR. */
export function getLatestSnapshot(
  prUuid: string,
): { revision: number; diff_content: string } | null {
  const row = getDatabase()
    .prepare(`
    SELECT d.revision, d.diff_content FROM diff_snapshots d
    JOIN pull_requests p ON p.id = d.pr_id
    WHERE p.uuid = ? ORDER BY d.revision DESC LIMIT 1
  `)
    .get(prUuid) as { revision: number; diff_content: string } | undefined;
  return row ?? null;
}

// =============================================================================
// Reviewed File Operations
// =============================================================================

// Marks (or re-marks) `filePath` reviewed, scoped to `commitSha` (null for
// the cumulative/PR-wide diff). `diff` is the file's diff in that scope. Upsert-by-delete-then-insert rather than an
// ON CONFLICT clause, since which of the two partial unique indexes applies
// depends on whether commitSha is null - `IS ?` (not `= ?`) is what makes the
// DELETE match a NULL commit_sha correctly.
export function setReviewedFile(
  prUuid: string,
  filePath: string,
  commitSha: string | null,
  contentHash: string,
  diff: string | null = null,
): void {
  const db = getDatabase();
  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) throw new Error(`PR ${prUuid} not found`);

  runTransaction(db, () => {
    db.prepare(
      'DELETE FROM reviewed_files WHERE pr_id = ? AND file_path = ? AND commit_sha IS ?',
    ).run(pr.id, filePath, commitSha);
    db.prepare(
      `INSERT INTO reviewed_files (pr_id, file_path, commit_sha, content_hash, diff)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(pr.id, filePath, commitSha, contentHash, diff);
  });
  checkpoint();
}

export function unsetReviewedFile(
  prUuid: string,
  filePath: string,
  commitSha: string | null,
): boolean {
  const db = getDatabase();
  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) return false;

  const result = db
    .prepare('DELETE FROM reviewed_files WHERE pr_id = ? AND file_path = ? AND commit_sha IS ?')
    .run(pr.id, filePath, commitSha);
  checkpoint();
  return result.changes > 0;
}

// Removes every per-file mark scoped to one commit at once - the "unmark
// whole commit" action, without needing to know which files that commit
// touches (unlike marking, which does - see the reviewed/commit API route).
export function unsetReviewedFilesForCommit(prUuid: string, commitSha: string): number {
  const db = getDatabase();
  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) return 0;

  const result = db
    .prepare('DELETE FROM reviewed_files WHERE pr_id = ? AND commit_sha = ?')
    .run(pr.id, commitSha);
  checkpoint();
  return Number(result.changes);
}

export function getReviewedFiles(prUuid: string): ReviewedFile[] {
  const db = getDatabase();
  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) return [];

  return db
    .prepare('SELECT * FROM reviewed_files WHERE pr_id = ?')
    .all(pr.id) as unknown as ReviewedFile[];
}

/** A change in a file's diff marked reviewed on its own (see lib/diff-changes.ts). */
export type ReviewedChange = {
  id: number;
  file_path: string;
  /** The change's text, as DiffChange.text has it. */
  change: string;
  marked_at: string;
};

export function getReviewedChanges(prUuid: string): ReviewedChange[] {
  const db = getDatabase();
  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) return [];

  return db
    .prepare('SELECT id, file_path, change, marked_at FROM reviewed_changes WHERE pr_id = ?')
    .all(pr.id) as unknown as ReviewedChange[];
}

/** What unmarking changes removes and keeps, applied by updateReviewedChanges. */
export type ReviewedChangesUpdate = {
  /** reviewed_changes rows to delete, by id. */
  removeChanges: number[];
  /** reviewed_files marks to delete. */
  removeMarks: { filePath: string; commitSha: string | null }[];
  /** Changes to mark on their own, such as the others a removed mark covered. */
  addChanges: { filePath: string; change: string }[];
};

// Applies a ReviewedChangesUpdate in one transaction, so a file mark is never
// removed without its changes that stay reviewed.
export function updateReviewedChanges(prUuid: string, update: ReviewedChangesUpdate): void {
  const db = getDatabase();
  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) throw new Error(`PR ${prUuid} not found`);

  runTransaction(db, () => {
    const removeChange = db.prepare('DELETE FROM reviewed_changes WHERE pr_id = ? AND id = ?');
    for (const id of update.removeChanges) removeChange.run(pr.id, id);
    const removeMark = db.prepare(
      'DELETE FROM reviewed_files WHERE pr_id = ? AND file_path = ? AND commit_sha IS ?',
    );
    for (const mark of update.removeMarks) removeMark.run(pr.id, mark.filePath, mark.commitSha);
    const addChange = db.prepare(
      'INSERT OR IGNORE INTO reviewed_changes (pr_id, file_path, change) VALUES (?, ?, ?)',
    );
    for (const { filePath, change } of update.addChanges) addChange.run(pr.id, filePath, change);
  });
  checkpoint();
}

// One reviewed-file mark's new place and hash, as planReviewedFileMoves
// (lib/reviewed-marks.ts) computes them after a sync.
export interface ReviewedFileMoveRow {
  filePath: string;
  fromCommitSha: string | null;
  toCommitSha: string | null;
  contentHash: string;
  /** The diff the mark was made on, when the move learns it; omitted keeps the mark's own. */
  diff?: string;
}

// Moves each mark in `moves` to its new commit with its new hash, keeping
// when it was marked and the diff it was made on. Returns how many marks moved.
//
// Reads every source row up front, then deletes and re-inserts, rather than
// UPDATEing one mark at a time: a set of moves that chains (A -> B while
// B -> C) would otherwise let the first move overwrite the second's source
// row before it was read.
export function moveReviewedFiles(prUuid: string, moves: ReviewedFileMoveRow[]): number {
  if (moves.length === 0) return 0;

  const db = getDatabase();
  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) return 0;

  const select = db.prepare(
    'SELECT marked_at, diff FROM reviewed_files WHERE pr_id = ? AND file_path = ? AND commit_sha IS ?',
  );
  const rows = moves
    .map((move) => {
      const row = select.get(pr.id, move.filePath, move.fromCommitSha) as
        | Pick<ReviewedFile, 'marked_at' | 'diff'>
        | undefined;
      return row ? { ...move, markedAt: row.marked_at, diff: move.diff ?? row.diff } : null;
    })
    .filter((row) => row !== null);
  if (rows.length === 0) return 0;

  runTransaction(db, () => {
    const del = db.prepare(
      'DELETE FROM reviewed_files WHERE pr_id = ? AND file_path = ? AND commit_sha IS ?',
    );
    for (const row of rows) {
      del.run(pr.id, row.filePath, row.fromCommitSha);
      del.run(pr.id, row.filePath, row.toCommitSha);
    }

    // A mark already on the destination is replaced by the one moving onto
    // it (same file, same commit, and the moved one is the mark the reviewer
    // made on these changes).
    const ins = db.prepare(
      `INSERT OR REPLACE INTO reviewed_files
         (pr_id, file_path, commit_sha, content_hash, diff, marked_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const row of rows) {
      ins.run(pr.id, row.filePath, row.toCommitSha, row.contentHash, row.diff, row.markedAt);
    }
  });
  checkpoint();
  return rows.length;
}

// =============================================================================
// Reviewed Commit Message Operations
// =============================================================================

// Marks (or re-marks) one commit's message reviewed. Plain ON CONFLICT upsert
// - unlike setReviewedFile, commit_sha is never NULL here, so there is only
// one unique index to conflict against. `message` is the text `contentHash`
// was computed from.
export function setReviewedCommitMessage(
  prUuid: string,
  commitSha: string,
  contentHash: string,
  message: string | null = null,
): void {
  const db = getDatabase();
  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) throw new Error(`PR ${prUuid} not found`);

  db.prepare(
    `INSERT INTO reviewed_commit_messages (pr_id, commit_sha, content_hash, message)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(pr_id, commit_sha)
     DO UPDATE SET content_hash = excluded.content_hash, message = excluded.message,
                   marked_at = CURRENT_TIMESTAMP`,
  ).run(pr.id, commitSha, contentHash, message);
  checkpoint();
}

export function unsetReviewedCommitMessage(prUuid: string, commitSha: string): boolean {
  const db = getDatabase();
  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) return false;

  const result = db
    .prepare('DELETE FROM reviewed_commit_messages WHERE pr_id = ? AND commit_sha = ?')
    .run(pr.id, commitSha);
  checkpoint();
  return result.changes > 0;
}

export function getReviewedCommitMessages(prUuid: string): ReviewedCommitMessage[] {
  const db = getDatabase();
  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) return [];

  return db
    .prepare('SELECT * FROM reviewed_commit_messages WHERE pr_id = ?')
    .all(pr.id) as unknown as ReviewedCommitMessage[];
}

// The reviewed_commit_messages counterpart of moveReviewedFiles, for a sync
// that rewrote commits: each mark follows its commit, with content_hash
// untouched, so a reworded message reads as not current. Marks on a commit
// that matched nothing stay where they are. A chained mapping is handled by
// deleting every source row before re-inserting.
export function relocateReviewedCommitMessages(
  prUuid: string,
  matched: Map<string, string>,
): number {
  const moves = [...matched].filter(([oldSha, newSha]) => oldSha !== newSha);
  if (moves.length === 0) return 0;

  const db = getDatabase();
  const pr = db.prepare('SELECT id FROM pull_requests WHERE uuid = ?').get(prUuid) as
    | { id: number }
    | undefined;
  if (!pr) return 0;

  const newShaByOldSha = new Map(moves);
  const placeholders = moves.map(() => '?').join(', ');
  const rows = db
    .prepare(
      `SELECT commit_sha, content_hash, message, marked_at FROM reviewed_commit_messages
       WHERE pr_id = ? AND commit_sha IN (${placeholders})`,
    )
    .all(pr.id, ...moves.map(([oldSha]) => oldSha)) as Pick<
    ReviewedCommitMessage,
    'commit_sha' | 'content_hash' | 'message' | 'marked_at'
  >[];
  if (rows.length === 0) return 0;

  runTransaction(db, () => {
    const del = db.prepare(
      'DELETE FROM reviewed_commit_messages WHERE pr_id = ? AND commit_sha = ?',
    );
    for (const row of rows) del.run(pr.id, row.commit_sha);

    const ins = db.prepare(
      `INSERT OR REPLACE INTO reviewed_commit_messages
         (pr_id, commit_sha, content_hash, message, marked_at)
       VALUES (?, ?, ?, ?, ?)`,
    );
    for (const row of rows) {
      ins.run(
        pr.id,
        newShaByOldSha.get(row.commit_sha)!,
        row.content_hash,
        row.message,
        row.marked_at,
      );
    }
  });
  checkpoint();
  return rows.length;
}

// =============================================================================
// Comment Reply Operations
// =============================================================================

export interface AddReplyOptions {
  /** Defaults to the default human author. */
  authorId?: number;
  /** See Comment.source_url. */
  sourceUrl?: string | null;
}

export function addReply(
  commentUuid: string,
  content: string,
  options: AddReplyOptions = {},
): string {
  const authorId = options.authorId ?? getDefaultHumanAuthor().id;
  const db = getDatabase();
  const replyUuid = generateUuid();

  const comment = db.prepare('SELECT id, pr_id FROM comments WHERE uuid = ?').get(commentUuid) as
    | { id: number; pr_id: number }
    | undefined;
  if (!comment) throw new Error(`Comment ${commentUuid} not found`);

  runTransaction(db, () => {
    db.prepare(`
      INSERT INTO comment_replies (uuid, comment_id, author_id, content, source_url)
      VALUES (?, ?, ?, ?, ?)
    `).run(replyUuid, comment.id, authorId, content, options.sourceUrl ?? null);

    db.prepare('UPDATE pull_requests SET updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
      comment.pr_id,
    );
  });
  checkpoint();
  return replyUuid;
}

export function updateReplyContent(replyUuid: string, content: string): boolean {
  const db = getDatabase();
  const result = db
    .prepare('UPDATE comment_replies SET content = ?, edited_at = CURRENT_TIMESTAMP WHERE uuid = ?')
    .run(content, replyUuid);
  checkpoint();
  return result.changes > 0;
}

export function deleteReply(replyUuid: string): boolean {
  const db = getDatabase();
  const result = db.prepare('DELETE FROM comment_replies WHERE uuid = ?').run(replyUuid);
  checkpoint();
  return result.changes > 0;
}

export function getReplies(commentUuid: string): CommentReply[] {
  const db = getDatabase();

  const comment = db.prepare('SELECT id FROM comments WHERE uuid = ?').get(commentUuid) as
    | { id: number }
    | undefined;
  if (!comment) return [];

  return db
    .prepare(`${REPLY_SELECT} WHERE cr.comment_id = ? ORDER BY cr.created_at, cr.id`)
    .all(comment.id) as unknown as CommentReply[];
}

export function getReplyByUuid(replyUuid: string): CommentReply | null {
  const db = getDatabase();
  const row = db.prepare(`${REPLY_SELECT} WHERE cr.uuid = ?`).get(replyUuid);
  return (row as CommentReply | undefined) ?? null;
}

export function getCommentByUuid(commentUuid: string): Comment | null {
  const db = getDatabase();
  const row = db.prepare(`${COMMENT_SELECT} WHERE c.uuid = ?`).get(commentUuid);
  return (row as Comment | undefined) ?? null;
}

/** Get a comment by its row id, which is what a reply's comment_id holds. */
export function getCommentById(commentId: number): Comment | null {
  const db = getDatabase();
  const row = db.prepare(`${COMMENT_SELECT} WHERE c.id = ?`).get(commentId);
  return (row as Comment | undefined) ?? null;
}

/**
 * Map each source_url already mirrored into this PR, from comments and replies,
 * to the UUID of the local comment it belongs to (for a reply, its parent's).
 * `mirror` uses it to skip what it already copied and to add new replies to
 * the right thread.
 */
export function getMirroredSourceUrls(prUuid: string): Map<string, string> {
  const db = getDatabase();
  const rows = db
    .prepare(`
    SELECT c.source_url, c.uuid FROM comments c
    JOIN pull_requests p ON p.id = c.pr_id
    WHERE p.uuid = ? AND c.source_url IS NOT NULL
    UNION ALL
    SELECT cr.source_url, c.uuid FROM comment_replies cr
    JOIN comments c ON c.id = cr.comment_id
    JOIN pull_requests p ON p.id = c.pr_id
    WHERE p.uuid = ? AND cr.source_url IS NOT NULL
  `)
    .all(prUuid, prUuid) as Array<{ source_url: string; uuid: string }>;
  return new Map(rows.map((row) => [row.source_url, row.uuid]));
}

/**
 * Re-anchor a line comment by hand, for one relocateComments() could not
 * follow. Stores a new anchor so later syncs track the new location, and sets
 * the comment active again. Any old-side pairing is cleared, since it
 * referred to the old location.
 */
export function moveComment(
  commentUuid: string,
  filePath: string,
  lineNumber: number,
  endLineNumber: number,
  lineType: LineType,
  commitSha: string | null,
  anchor: CommentAnchor,
): void {
  const db = getDatabase();
  const result = db
    .prepare(`
    UPDATE comments
    SET file_path = ?, line_number = ?, end_line_number = ?, line_type = ?,
        commit_sha = ?, anchor_content = ?, anchor_context_before = ?,
        anchor_context_after = ?, status = ?, paired_line_number = NULL,
        paired_end_line_number = NULL
    WHERE uuid = ?
  `)
    .run(
      filePath,
      lineNumber,
      endLineNumber,
      lineType,
      commitSha,
      anchor.content,
      anchor.contextBefore,
      anchor.contextAfter,
      CommentRelocationStatus.Active,
      commentUuid,
    );
  checkpoint();
  if (result.changes === 0) throw new Error(`Comment ${commentUuid} not found`);
}

/**
 * Re-anchor a commit-message comment onto another commit by hand, for one
 * relocateComments() could not follow, and set it active again.
 */
export function moveCommitMessageComment(commentUuid: string, commitSha: string): void {
  const db = getDatabase();
  const result = db
    .prepare('UPDATE comments SET commit_sha = ?, status = ? WHERE uuid = ? AND target_type = ?')
    .run(commitSha, CommentRelocationStatus.Active, commentUuid, CommentTargetType.CommitMessage);
  checkpoint();
  if (result.changes === 0) throw new Error(`Commit-message comment ${commentUuid} not found`);
}

export function getCommentsWithReplies(
  prUuid: string,
  unresolvedOnly: boolean = false,
): Array<{ comment: Comment; replies: CommentReply[] }> {
  const comments = getComments(prUuid, { unresolvedOnly });
  return comments.map((comment) => ({
    comment,
    replies: getReplies(comment.uuid),
  }));
}

// =============================================================================
// Repo Conversation Operations
// =============================================================================

export function createRepoConversation(
  repoPath: string,
  filePath: string,
  lineNumber: number,
  content: string,
  authorKind: AuthorKind = AuthorKind.Human,
  anchor?: {
    content: string;
    contextBefore: string;
    contextAfter: string;
    commit: string;
  },
): string {
  const conversationUuid = generateUuid();
  const messageUuid = generateUuid();
  // Resolved before getDatabase() below: getDefaultAgentAuthor/getDefaultHumanAuthor
  // call getDatabase() internally too, and if that triggers a reconnect (the
  // db file's mtime check in getDatabase() detects a change), a `db`
  // reference captured before this point would be left pointing at a
  // now-closed connection.
  const authorId = (
    authorKind === AuthorKind.Agent ? getDefaultAgentAuthor() : getDefaultHumanAuthor()
  ).id;
  const db = getDatabase();

  runTransaction(db, () => {
    // Create conversation
    db.prepare(`
      INSERT INTO repo_conversations
      (uuid, repo_path, file_path, line_number, anchor_content, anchor_context_before, anchor_context_after, anchor_commit, current_line_number)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      conversationUuid,
      repoPath,
      filePath,
      lineNumber,
      anchor?.content || null,
      anchor?.contextBefore || null,
      anchor?.contextAfter || null,
      anchor?.commit || null,
      lineNumber,
    );

    // Get the conversation id
    const conv = db
      .prepare('SELECT id FROM repo_conversations WHERE uuid = ?')
      .get(conversationUuid) as { id: number };

    // Create first message
    db.prepare(`
      INSERT INTO repo_conversation_messages (uuid, conversation_id, author_id, content)
      VALUES (?, ?, ?, ?)
    `).run(messageUuid, conv.id, authorId, content);
  });
  checkpoint();
  return conversationUuid;
}

export function getRepoConversation(uuid: string): RepoConversation | null {
  const db = getDatabase();
  const row = db.prepare('SELECT * FROM repo_conversations WHERE uuid = ?').get(uuid);
  return (row as RepoConversation | undefined) ?? null;
}

export function listRepoConversations(
  options: {
    repoPath: string;
    filePath?: string;
    status?: ConversationStatus | 'all';
    limit?: number;
  } = { repoPath: '' },
): RepoConversationWithMessages[] {
  const db = getDatabase();
  const { repoPath, filePath, status = 'all', limit = 100 } = options;

  let query = 'SELECT * FROM repo_conversations WHERE repo_path = ?';
  const params: (string | number)[] = [repoPath];

  if (filePath) {
    query += ' AND file_path = ?';
    params.push(filePath);
  }

  if (status !== 'all') {
    query += ' AND status = ?';
    params.push(status);
  }

  query += ' ORDER BY updated_at DESC LIMIT ?';
  params.push(limit);

  const conversations = db.prepare(query).all(...params) as unknown as RepoConversation[];

  return conversations.map((conv) => {
    const messages = db
      .prepare(`
      SELECT rcm.id, rcm.uuid, rcm.conversation_id, rcm.author_id, a.name AS author, a.kind AS author_kind, rcm.content, rcm.created_at
      FROM repo_conversation_messages rcm
      JOIN authors a ON a.id = rcm.author_id
      WHERE rcm.conversation_id = ?
      ORDER BY rcm.created_at ASC
    `)
      .all(conv.id) as unknown as RepoConversationMessage[];

    return {
      conversation: conv,
      messages,
      message_count: messages.length,
    };
  });
}

export function getRepoConversationWithMessages(uuid: string): RepoConversationWithMessages | null {
  const db = getDatabase();
  const conv = db.prepare('SELECT * FROM repo_conversations WHERE uuid = ?').get(uuid) as
    | RepoConversation
    | undefined;
  if (!conv) return null;

  const messages = db
    .prepare(`
    SELECT rcm.id, rcm.uuid, rcm.conversation_id, rcm.author_id, a.name AS author, a.kind AS author_kind, rcm.content, rcm.created_at
    FROM repo_conversation_messages rcm
    JOIN authors a ON a.id = rcm.author_id
    WHERE rcm.conversation_id = ?
    ORDER BY rcm.created_at ASC
  `)
    .all(conv.id) as unknown as RepoConversationMessage[];

  return {
    conversation: conv,
    messages,
    message_count: messages.length,
  };
}

export function addRepoConversationMessage(
  conversationUuid: string,
  content: string,
  authorKind: AuthorKind = AuthorKind.Human,
): string {
  const messageUuid = generateUuid();
  // Resolved before getDatabase() below - see the matching comment in
  // createRepoConversation for why this ordering matters.
  const authorId = (
    authorKind === AuthorKind.Agent ? getDefaultAgentAuthor() : getDefaultHumanAuthor()
  ).id;
  const db = getDatabase();

  const conv = db
    .prepare('SELECT id FROM repo_conversations WHERE uuid = ?')
    .get(conversationUuid) as { id: number } | undefined;
  if (!conv) throw new Error(`Conversation ${conversationUuid} not found`);

  runTransaction(db, () => {
    db.prepare(`
      INSERT INTO repo_conversation_messages (uuid, conversation_id, author_id, content)
      VALUES (?, ?, ?, ?)
    `).run(messageUuid, conv.id, authorId, content);

    db.prepare(`
      UPDATE repo_conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(conv.id);
  });
  checkpoint();
  return messageUuid;
}

export function updateRepoConversationStatus(uuid: string, status: ConversationStatus): boolean {
  const db = getDatabase();
  const result = db
    .prepare(`
    UPDATE repo_conversations
    SET status = ?, updated_at = CURRENT_TIMESTAMP
    WHERE uuid = ?
  `)
    .run(status, uuid);
  checkpoint();
  return result.changes > 0;
}

export function updateRepoConversationAnchor(
  uuid: string,
  currentLineNumber: number | null,
  fileExists: boolean = true,
): boolean {
  const db = getDatabase();
  const result = db
    .prepare(`
    UPDATE repo_conversations
    SET current_line_number = ?, file_exists = ?, updated_at = CURRENT_TIMESTAMP
    WHERE uuid = ?
  `)
    .run(currentLineNumber, fileExists ? 1 : 0, uuid);
  checkpoint();
  return result.changes > 0;
}

export function getConversationCountsByFile(repoPath: string): Record<string, number> {
  const db = getDatabase();
  const rows = db
    .prepare(`
    SELECT file_path, COUNT(*) as count
    FROM repo_conversations
    WHERE repo_path = ? AND status != 'resolved'
    GROUP BY file_path
  `)
    .all(repoPath) as Array<{ file_path: string; count: number }>;

  const counts: Record<string, number> = {};
  for (const row of rows) {
    counts[row.file_path] = row.count;
  }
  return counts;
}

export function deleteRepoConversation(uuid: string): boolean {
  const db = getDatabase();
  const result = db.prepare('DELETE FROM repo_conversations WHERE uuid = ?').run(uuid);
  checkpoint();
  return result.changes > 0;
}

// =============================================================================
// Author Operations
// =============================================================================

export function getSetting(key: string): string | null {
  const db = getDatabase();
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function setSetting(key: string, value: string): void {
  const db = getDatabase();
  db.prepare(`
    INSERT INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
  `).run(key, value);
  checkpoint();
}

export function listAuthors(): Author[] {
  const db = getDatabase();
  return db.prepare('SELECT * FROM authors ORDER BY kind, name').all() as unknown as Author[];
}

export function getAuthorById(id: number): Author | null {
  const db = getDatabase();
  const row = db.prepare('SELECT * FROM authors WHERE id = ?').get(id);
  return (row as Author | undefined) ?? null;
}

export function getAuthorByName(name: string): Author | null {
  const db = getDatabase();
  const row = db.prepare('SELECT * FROM authors WHERE name = ? COLLATE NOCASE').get(name);
  return (row as Author | undefined) ?? null;
}

export function getDefaultHumanAuthor(): Author {
  const id = getSetting('default_human_author_id');
  const author = id ? getAuthorById(Number(id)) : null;
  if (!author) throw new Error('No default human author configured');
  return author;
}

export function getDefaultAgentAuthor(): Author {
  const id = getSetting('default_agent_author_id');
  const author = id ? getAuthorById(Number(id)) : null;
  if (!author) throw new Error('No default agent author configured');
  return author;
}

export function createAuthor(kind: AuthorKind, name: string, email: string | null = null): Author {
  const db = getDatabase();
  try {
    const result = db
      .prepare('INSERT INTO authors (kind, name, email) VALUES (?, ?, ?)')
      .run(kind, name, email);
    checkpoint();
    return getAuthorById(result.lastInsertRowid as number)!;
  } catch (e) {
    if (e instanceof Error && /UNIQUE constraint failed/i.test(e.message)) {
      throw new Error(`An author named "${name}" already exists`);
    }
    throw e;
  }
}

/**
 * Resolve a CLI --author value to an author id: "me" is the default human
 * author, "claude" the default agent author, and anything else must be a
 * registered author's name (case-insensitive).
 */
export function resolveAuthorId(author: string): number {
  if (author === 'me') return getDefaultHumanAuthor().id;
  if (author === 'claude') return getDefaultAgentAuthor().id;
  const found = getAuthorByName(author);
  if (!found) {
    throw new Error(
      `Unknown author '${author}'. Run 'claude-reviewer authors list' to see ` +
        "registered authors, or 'claude-reviewer authors add' to register a new one.",
    );
  }
  return found.id;
}

/** Get the author with this name, creating it as `kind` if it does not exist. */
export function ensureAuthor(kind: AuthorKind, name: string): Author {
  return getAuthorByName(name) ?? createAuthor(kind, name);
}

export function updateAuthor(
  id: number,
  updates: { name?: string; email?: string | null },
): Author {
  const db = getDatabase();
  const existing = getAuthorById(id);
  if (!existing) throw new Error(`Author ${id} not found`);

  const name = updates.name ?? existing.name;
  const email = updates.email !== undefined ? updates.email : existing.email;

  try {
    db.prepare(
      'UPDATE authors SET name = ?, email = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    ).run(name, email, id);
    checkpoint();
  } catch (e) {
    if (e instanceof Error && /UNIQUE constraint failed/i.test(e.message)) {
      throw new Error(`An author named "${name}" already exists`);
    }
    throw e;
  }
  return getAuthorById(id)!;
}

export function deleteAuthor(id: number): void {
  const db = getDatabase();
  const author = getAuthorById(id);
  if (!author) throw new Error(`Author ${id} not found`);

  const replyCount = (
    db.prepare('SELECT COUNT(*) as count FROM comment_replies WHERE author_id = ?').get(id) as {
      count: number;
    }
  ).count;
  const messageCount = (
    db
      .prepare('SELECT COUNT(*) as count FROM repo_conversation_messages WHERE author_id = ?')
      .get(id) as { count: number }
  ).count;
  const totalReferences = replyCount + messageCount;
  if (totalReferences > 0) {
    throw new Error(
      `Cannot delete "${author.name}" - referenced by ${totalReferences} repl${totalReferences === 1 ? 'y' : 'ies'}`,
    );
  }

  const defaultKey =
    author.kind === AuthorKind.Human ? 'default_human_author_id' : 'default_agent_author_id';
  if (getSetting(defaultKey) === String(id)) {
    throw new Error(
      `Cannot delete "${author.name}" - it's the current default ${author.kind}. Set a different default first.`,
    );
  }

  db.prepare('DELETE FROM authors WHERE id = ?').run(id);
  checkpoint();
}

export function setDefaultAuthor(id: number): void {
  const author = getAuthorById(id);
  if (!author) throw new Error(`Author ${id} not found`);
  const key =
    author.kind === AuthorKind.Human ? 'default_human_author_id' : 'default_agent_author_id';
  setSetting(key, String(id));
}

// =============================================================================
// Utility
// =============================================================================

export function closeDatabase(): void {
  if (db) {
    db.close();
    db = null;
  }
}
