// @vitest-environment node
import { commentJson, printComment } from '../../cli/comment-format';
import { setOutputSink } from '../../cli/output';
import type { Comment, CommentReply } from '../../lib/database';
import {
  AuthorKind,
  CommentRelocationStatus,
  CommentResolutionMode,
  CommentTargetType,
  LineType,
  ReviewAction,
} from '../../lib/enum';

function makeComment(overrides: Partial<Comment> = {}): Comment {
  return {
    id: 1,
    uuid: 'abc12345',
    pr_id: 1,
    file_path: 'a.py',
    line_number: 1,
    end_line_number: 1,
    commit_sha: null,
    target_type: CommentTargetType.Line,
    line_type: LineType.New,
    content: 'looks good',
    resolved: false,
    resolution_mode: CommentResolutionMode.Fix,
    review_action: null,
    anchor_content: null,
    anchor_context_before: null,
    anchor_context_after: null,
    status: CommentRelocationStatus.Active,
    created_at: '2026-01-01 00:00:00',
    paired_line_number: null,
    paired_end_line_number: null,
    author_id: null,
    author: null,
    author_kind: AuthorKind.Human,
    source_url: null,
    edited_at: null,
    ...overrides,
  };
}

function makeReply(overrides: Partial<CommentReply> = {}): CommentReply {
  return {
    id: 2,
    uuid: 'r1',
    comment_id: 1,
    author_id: 1,
    author: 'Claude',
    author_kind: AuthorKind.Agent,
    content: '',
    source_url: null,
    edited_at: null,
    created_at: '2026-01-01 00:00:00',
    ...overrides,
  };
}

/** What printComment prints, without styling. */
function printed(c: Comment, replies: CommentReply[] = []): string {
  let output = '';
  const restore = setOutputSink({ write: (text) => (output += text), color: false });
  try {
    printComment(c, replies);
  } finally {
    restore();
  }
  return output;
}

describe('printComment', () => {
  test('shows the short SHA for a commit-scoped comment', () => {
    expect(printed(makeComment({ commit_sha: '0123456789abcdef' }))).toContain('a.py:1 [0123456]');
  });

  test('omits the commit tag for a cumulative comment', () => {
    expect(printed(makeComment())).toContain('a.py:1  ·');
  });

  test('shows a commit message location for a commit message comment', () => {
    const output = printed(
      makeComment({
        file_path: '',
        line_number: 0,
        end_line_number: 0,
        content: 'please explain why, not just what',
        commit_sha: '0123456789abcdef',
        target_type: CommentTargetType.CommitMessage,
      }),
    );

    expect(output).toContain('commit message [0123456]');
    expect(output).not.toContain('a.py');
  });

  test('shows a changes requested location for a review summary comment', () => {
    const output = printed(
      makeComment({
        file_path: '',
        line_number: 0,
        end_line_number: 0,
        content: 'Please add tests for the new endpoint before merging.',
        target_type: CommentTargetType.ReviewSummary,
        review_action: ReviewAction.RequestChanges,
      }),
    );

    expect(output).toContain('changes requested');
    expect(output).not.toContain('a.py');
  });

  test('shows an approved location for an approve review summary comment', () => {
    const output = printed(
      makeComment({
        file_path: '',
        line_number: 0,
        end_line_number: 0,
        content: 'Nice cleanup.',
        target_type: CommentTargetType.ReviewSummary,
        review_action: ReviewAction.Approve,
      }),
    );

    expect(output).toContain('approved');
    expect(output).not.toContain('changes requested');
  });

  test('prints a suggestion fence as a labeled code block', () => {
    const output = printed(
      makeComment({ content: 'Off by one.\n\n```suggestion\nreturn total - 1\n```' }),
    );

    expect(output).toContain('Off by one.');
    expect(output).toContain('Suggested change:');
    expect(output).toContain('return total - 1');
    expect(output).not.toContain('```suggestion');
  });

  test('prints a suggestion in a reply', () => {
    const output = printed(makeComment({ content: '```suggestion\nreturn total - 1\n```' }), [
      makeReply({ content: 'Or clamp it:\n\n```suggestion\nreturn max(total - 1, 0)\n```' }),
    ]);

    expect(output).toContain('↳ Claude (r1):');
    expect(output).toContain('Or clamp it:');
    expect(output.split('Suggested change:').length - 1).toBe(2);
    expect(output).toContain('return max(total - 1, 0)');
    expect(output).not.toContain('```');
  });

  test('prints a comment without a suggestion as it is', () => {
    const output = printed(makeComment());

    expect(output).toContain('looks good');
    expect(output).not.toContain('Suggested change:');
  });

  test('omits the resolution mode tag for the default fix mode', () => {
    const output = printed(makeComment({ resolution_mode: CommentResolutionMode.Fix }));

    expect(output).not.toContain('discuss');
    expect(output).not.toContain('fix-if-agreed');
  });

  test('shows the discuss tag', () => {
    const output = printed(
      makeComment({
        content: "what's the reasoning here?",
        resolution_mode: CommentResolutionMode.Discuss,
      }),
    );

    expect(output).toContain('[discuss]');
  });

  test('shows the fix-if-agreed tag', () => {
    const output = printed(
      makeComment({
        content: 'consider renaming this',
        resolution_mode: CommentResolutionMode.FixIfAgreed,
      }),
    );

    expect(output).toContain('[fix-if-agreed]');
  });

  test('prints brackets in user text literally', () => {
    const output = printed(makeComment({ file_path: '[id]/page.tsx', content: 'use [red]x' }));

    expect(output).toContain('[id]/page.tsx:1');
    expect(output).toContain('use [red]x');
  });
});

describe('commentJson', () => {
  test("breaks out a reply's suggestions", () => {
    const { replies } = commentJson(makeComment({ content: 'off by one' }), [
      makeReply({ content: '```suggestion\nreturn total - 1\n```' }),
    ]);

    expect(replies).toEqual([
      {
        uuid: 'r1',
        author: 'Claude',
        author_kind: 'agent',
        text: '```suggestion\nreturn total - 1\n```',
        suggestions: [['return total - 1']],
        source_url: null,
        edited_at: null,
      },
    ]);
  });

  test('converts SQLite 0/1 resolved to a boolean', () => {
    const fromSqlite = makeComment({ resolved: 1 as unknown as boolean });

    expect(commentJson(fromSqlite, []).resolved).toBe(true);
  });
});
