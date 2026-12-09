"""Tests for mirroring GitHub PR comments: the payload parser and `mirror`."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

import pytest
from click.testing import CliRunner

from claude_reviewer import database as db
from claude_reviewer.cli import main
from claude_reviewer.github_mirror import MirrorItem, Skipped, classify, parse_payload, plan
from claude_reviewer.models import CommentRelocationStatus

URL = "https://github.com/o/r/pull/7"


def _user(login: str = "octocat", type_: str = "User") -> dict[str, Any]:
    return {"login": login, "type": type_}


def _review_comment(id_: int, **overrides: Any) -> dict[str, Any]:
    return {
        "id": id_,
        "html_url": f"{URL}#discussion_r{id_}",
        "diff_hunk": "@@ -1,3 +1,3 @@",
        "path": "app.py",
        "line": 2,
        "start_line": None,
        "side": "RIGHT",
        "original_line": 2,
        "original_start_line": None,
        "user": _user(),
        "body": f"comment {id_}",
        "created_at": f"2026-12-01T00:00:{id_:02d}Z",
        **overrides,
    }


def _review(id_: int, state: str, body: str = "") -> dict[str, Any]:
    return {
        "id": id_,
        "html_url": f"{URL}#pullrequestreview-{id_}",
        "state": state,
        "submitted_at": f"2026-12-01T00:01:{id_:02d}Z",
        "user": _user("reviewer"),
        "body": body,
    }


def _issue_comment(id_: int, **overrides: Any) -> dict[str, Any]:
    return {
        "id": id_,
        "html_url": f"{URL}#issuecomment-{id_}",
        "issue_url": "https://api.github.com/repos/o/r/issues/7",
        "user": _user(),
        "body": f"issue comment {id_}",
        "created_at": f"2026-12-01T00:02:{id_:02d}Z",
        **overrides,
    }


class TestParsePayload:
    def test_concatenated_pages_and_objects(self) -> None:
        text = '[{"id": 1}, {"id": 2}]\n[{"id": 3}]  {"id": 4}\n'
        assert [o["id"] for o in parse_payload(text)] == [1, 2, 3, 4]

    def test_empty(self) -> None:
        assert parse_payload("  \n") == []

    def test_rejects_non_objects(self) -> None:
        with pytest.raises(ValueError):
            parse_payload("[1, 2]")


class TestClassify:
    def test_line_comment(self) -> None:
        item = classify(_review_comment(1, start_line=1, line=3, side="LEFT"))
        assert isinstance(item, MirrorItem)
        assert (item.kind, item.path, item.start_line, item.end_line) == ("line", "app.py", 1, 3)
        assert item.line_type == "old"
        assert item.author == "github:octocat"
        assert item.author_kind == "human"
        assert not item.outdated

    def test_outdated_comment_falls_back_to_original_line(self) -> None:
        item = classify(_review_comment(1, line=None, original_line=5))
        assert isinstance(item, MirrorItem)
        assert item.outdated
        assert item.end_line == 5

    def test_bot_is_an_agent(self) -> None:
        item = classify(_review_comment(1, user=_user("copilot[bot]", "Bot")))
        assert isinstance(item, MirrorItem)
        assert (item.author, item.author_kind) == ("github:copilot[bot]", "agent")

    def test_deleted_user_is_ghost(self) -> None:
        item = classify(_issue_comment(1, user=None))
        assert isinstance(item, MirrorItem)
        assert item.author == "github:ghost"

    def test_reply(self) -> None:
        item = classify(_review_comment(2, in_reply_to_id=1))
        assert isinstance(item, MirrorItem)
        assert (item.kind, item.in_reply_to) == ("reply", 1)

    def test_file_level_comment_is_skipped(self) -> None:
        assert isinstance(classify(_review_comment(1, subject_type="file", line=None)), Skipped)

    @pytest.mark.parametrize(
        ("state", "body", "action"),
        [
            ("APPROVED", "", "approve"),
            ("CHANGES_REQUESTED", "fix it", "request_changes"),
            ("COMMENTED", "thoughts", "comment"),
        ],
    )
    def test_review(self, state: str, body: str, action: str) -> None:
        item = classify(_review(1, state, body))
        assert isinstance(item, MirrorItem)
        assert (item.kind, item.review_action) == ("pr", action)

    @pytest.mark.parametrize("state", ["PENDING", "DISMISSED"])
    def test_unsubmitted_review_is_skipped(self, state: str) -> None:
        assert isinstance(classify(_review(1, state, "x")), Skipped)

    def test_empty_comment_review_is_skipped(self) -> None:
        assert isinstance(classify(_review(1, "COMMENTED", "")), Skipped)

    def test_issue_comment(self) -> None:
        item = classify(_issue_comment(1))
        assert isinstance(item, MirrorItem)
        assert (item.kind, item.review_action) == ("pr", "comment")

    def test_plan_orders_oldest_first_and_dedupes(self) -> None:
        items, _ = plan(
            [_review_comment(2, in_reply_to_id=1), _review_comment(1), _review_comment(1)]
        )
        assert [i.source_id for i in items] == [1, 2]


def _run_git(cwd: Path, args: list[str]) -> str:
    result = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=True)
    return result.stdout.strip()


class TestMirrorCommand:
    @pytest.fixture
    def pr_uuid(self, temp_db: Path, tmp_path: Path) -> str:
        repo = tmp_path / "repo"
        repo.mkdir()
        _run_git(repo, ["init", "-b", "main"])
        _run_git(repo, ["config", "user.email", "test@example.com"])
        _run_git(repo, ["config", "user.name", "Test User"])
        (repo / "app.py").write_text("one\ntwo\nthree\n")
        _run_git(repo, ["add", "app.py"])
        _run_git(repo, ["commit", "-m", "base"])
        _run_git(repo, ["checkout", "-b", "feature"])
        (repo / "app.py").write_text("one\nTWO\nthree\n")
        _run_git(repo, ["commit", "-am", "shout"])
        return db.create_pr(
            repo_path=str(repo),
            title="PR",
            base_ref="main",
            head_ref="feature",
            base_commit=_run_git(repo, ["rev-parse", "main"]),
            head_commit=_run_git(repo, ["rev-parse", "feature"]),
            diff="d",
        )

    def _mirror(self, pr_uuid: str, *payloads: list[dict[str, Any]]) -> dict[str, Any]:
        stdin = "\n".join(json.dumps(p) for p in payloads)
        result = CliRunner().invoke(main, ["mirror", pr_uuid, "-f", "json"], input=stdin)
        assert result.exit_code == 0, result.output
        out: dict[str, Any] = json.loads(result.output)
        return out

    def test_mirrors_threads_reviews_and_conversation(self, pr_uuid: str) -> None:
        out = self._mirror(
            pr_uuid,
            [_review_comment(1), _review_comment(2, in_reply_to_id=1, user=_user("me2"))],
            [_review(3, "CHANGES_REQUESTED", "needs work")],
            [_issue_comment(4)],
        )

        assert len(out["added"]) == 4
        by_type = {c.target_type: c for c in db.get_comments(pr_uuid)}
        line = by_type["line"]
        assert (line.file_path, line.line_number, line.anchor_content) == ("app.py", 2, "TWO")
        assert line.author == "github:octocat"
        assert line.author_kind == "human"
        assert line.source_url == f"{URL}#discussion_r1"
        assert line.status == CommentRelocationStatus.ACTIVE

        [reply] = db.get_replies(line.uuid)
        assert (reply.author, reply.source_url) == ("github:me2", f"{URL}#discussion_r2")

        pr_level = [c for c in db.get_comments(pr_uuid) if c.target_type == "review_summary"]
        assert sorted(c.review_action or "" for c in pr_level) == ["comment", "request_changes"]

    def test_rerun_only_adds_new_comments(self, pr_uuid: str) -> None:
        self._mirror(pr_uuid, [_review_comment(1)])

        out = self._mirror(pr_uuid, [_review_comment(1), _review_comment(2, in_reply_to_id=1)])

        assert out["already_mirrored"] == 1
        assert [a["type"] for a in out["added"]] == ["reply"]
        [c] = db.get_comments(pr_uuid)
        assert len(db.get_replies(c.uuid)) == 1

    def test_unplaceable_line_comment_is_orphaned(self, pr_uuid: str) -> None:
        self._mirror(
            pr_uuid,
            [_review_comment(1, line=None, original_line=2), _review_comment(2, path="gone.py")],
        )

        comments = db.get_comments(pr_uuid)
        assert len(comments) == 2
        assert all(c.status == CommentRelocationStatus.ORPHANED for c in comments)

    def test_reply_without_its_thread_is_skipped(self, pr_uuid: str) -> None:
        out = self._mirror(pr_uuid, [_review_comment(2, in_reply_to_id=1)])

        assert out["added"] == []
        assert "first comment" in out["skipped"][0]["reason"]

    def test_dry_run_writes_nothing(self, pr_uuid: str) -> None:
        result = CliRunner().invoke(
            main, ["mirror", pr_uuid, "--dry-run"], input=json.dumps([_review_comment(1)])
        )

        assert result.exit_code == 0, result.output
        assert "Would mirror 1" in result.output
        assert db.get_comments(pr_uuid) == []
        assert db.get_author_by_name("github:octocat") is None

    def test_comments_shows_the_github_author_and_link(self, pr_uuid: str) -> None:
        self._mirror(pr_uuid, [_review_comment(1)])

        text = CliRunner().invoke(main, ["comments", pr_uuid]).output
        as_json = json.loads(CliRunner().invoke(main, ["comments", pr_uuid, "-f", "json"]).output)

        assert "by github:octocat" in text
        assert f"{URL}#discussion_r1" in text
        assert as_json["comments"][0]["source_url"] == f"{URL}#discussion_r1"
