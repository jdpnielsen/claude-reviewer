"""Tests for changing a thread after posting: `edit`, `retract`, `resolve`."""

from __future__ import annotations

from pathlib import Path

import pytest
from click.testing import CliRunner, Result

from claude_reviewer import database as db
from claude_reviewer.cli import main

GH = "https://github.com/o/r/pull/7#discussion_r1"


@pytest.fixture
def pr(temp_db: Path) -> str:
    return db.create_pr(
        repo_path="/nowhere",
        title="t",
        base_ref="main",
        head_ref="feature",
        base_commit="a" * 40,
        head_commit="b" * 40,
        diff="",
    )


def _comment(pr: str, author: str = "claude", **kw: object) -> str:
    return db.add_comment(pr, "app.py", 1, "original", author=author, **kw)  # type: ignore[arg-type]


def run(*args: str) -> Result:
    return CliRunner().invoke(main, list(args))


class TestEdit:
    def test_edits_an_agents_reply_and_marks_it_edited(self, pr: str) -> None:
        reply = db.add_reply(_comment(pr, author="me"), "fixed in abc", "claude")

        result = run("edit", pr, reply, "fixed in def")

        assert result.exit_code == 0, result.output
        edited = db.get_reply_by_uuid(reply)
        assert edited is not None
        assert edited.content == "fixed in def"
        assert edited.edited_at is not None

    def test_edits_an_agents_comment(self, pr: str) -> None:
        comment = _comment(pr)

        assert run("edit", pr, comment, "better wording").exit_code == 0

        updated = db.get_comment_by_uuid(comment)
        assert updated is not None
        assert (updated.content, updated.edited_at is not None) == ("better wording", True)

    def test_refuses_the_reviewers_text_without_force(self, pr: str) -> None:
        comment = _comment(pr, author="me")
        reply = db.add_reply(comment, "my reply", "me")

        for target in (comment, reply):
            result = run("edit", pr, target, "rewritten")
            assert result.exit_code == 1
            assert "not an agent" in result.output

        assert run("edit", pr, reply, "rewritten", "--force").exit_code == 0
        edited = db.get_reply_by_uuid(reply)
        assert edited is not None and edited.content == "rewritten"

    def test_refuses_mirrored_text_even_with_force(self, pr: str) -> None:
        db.ensure_author("agent", "github:copilot[bot]")
        comment = _comment(pr, author="github:copilot[bot]", source_url=GH)

        result = run("edit", pr, comment, "rewritten", "--force")

        assert result.exit_code == 1
        assert "mirrored from GitHub" in result.output
        unchanged = db.get_comment_by_uuid(comment)
        assert unchanged is not None and unchanged.content == "original"

    def test_refuses_an_item_on_another_pr(self, pr: str) -> None:
        other = db.create_pr("/nowhere", "u", "main", "other", "c" * 40, "d" * 40, "")
        comment = _comment(other)

        result = run("edit", pr, comment, "rewritten")

        assert result.exit_code == 1
        assert "No comment or reply" in result.output

    def test_refuses_empty_text(self, pr: str) -> None:
        assert run("edit", pr, _comment(pr), "  ").exit_code == 1


class TestRetract:
    def test_retracts_an_agents_reply(self, pr: str) -> None:
        comment = _comment(pr, author="me")
        reply = db.add_reply(comment, "oops, wrong thread", "claude")

        assert run("retract", pr, reply).exit_code == 0

        assert db.get_reply_by_uuid(reply) is None
        assert db.get_comment_by_uuid(comment) is not None

    def test_retracts_an_agents_comment_with_only_agent_replies(self, pr: str) -> None:
        comment = _comment(pr)
        db.add_reply(comment, "addendum", "claude")

        assert run("retract", pr, comment).exit_code == 0

        assert db.get_comment_by_uuid(comment) is None

    def test_refuses_a_thread_the_reviewer_replied_to(self, pr: str) -> None:
        comment = _comment(pr)
        db.add_reply(comment, "disagree", "me")

        result = run("retract", pr, comment)

        assert result.exit_code == 1
        assert "would delete" in result.output
        assert db.get_comment_by_uuid(comment) is not None
        assert run("retract", pr, comment, "--force").exit_code == 0
        assert db.get_comment_by_uuid(comment) is None

    def test_refuses_the_reviewers_comment_without_force(self, pr: str) -> None:
        comment = _comment(pr, author="me")

        assert run("retract", pr, comment).exit_code == 1
        assert db.get_comment_by_uuid(comment) is not None


class TestResolve:
    def test_resolves_and_reopens(self, pr: str) -> None:
        comment = _comment(pr, author="me")

        assert run("resolve", pr, comment).exit_code == 0
        resolved = db.get_comment_by_uuid(comment)
        assert resolved is not None and resolved.resolved

        assert run("resolve", pr, comment, "--reopen").exit_code == 0
        reopened = db.get_comment_by_uuid(comment)
        assert reopened is not None and not reopened.resolved

    def test_refuses_a_reply(self, pr: str) -> None:
        reply = db.add_reply(_comment(pr), "r", "claude")

        result = run("resolve", pr, reply)

        assert result.exit_code == 1
        assert "is a reply" in result.output


def test_comments_lists_reply_ids_and_edits(pr: str) -> None:
    comment = _comment(pr, author="me")
    reply = db.add_reply(comment, "first take", "claude")
    run("edit", pr, reply, "second take")

    output = run("comments", pr).output

    assert reply in output
    assert "edited" in output
    assert "second take" in output
