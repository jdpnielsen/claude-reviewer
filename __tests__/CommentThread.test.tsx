import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

import type { Comment, CommentReply } from '../app/prs/[id]/types';
import CommentThread, { type CommentThreadProps } from '../components/pr/CommentThread';
import { AuthorKind, CommentResolutionMode, CommentTargetType, LineType } from '../lib/enum';

type WriteText = (text: string) => Promise<void>;

function comment(uuid: string): Comment {
  return {
    id: 1,
    uuid,
    file_path: 'a.ts',
    line_number: 1,
    end_line_number: 1,
    commit_sha: null,
    target_type: CommentTargetType.Line,
    line_type: LineType.New,
    content: 'rename this',
    resolved: false,
    resolution_mode: CommentResolutionMode.Fix,
    review_action: null,
    created_at: '2026-09-25T00:00:00Z',
    paired_line_number: null,
    paired_end_line_number: null,
    anchor_content: null,
    anchor_context_before: null,
    anchor_context_after: null,
    author: null,
    author_kind: AuthorKind.Human,
    source_url: null,
    edited_at: null,
  };
}

function renderThread(uuid: string) {
  const noop = () => {};
  return render(
    <CommentThread
      item={{ comment: comment(uuid), replies: [] }}
      editingComment={null}
      setEditingComment={noop}
      editComment={noop}
      resolveComment={noop}
      deleteComment={noop}
      deleteReply={noop}
      replyingTo={null}
      setReplyingTo={noop}
      replyContent=""
      setReplyContent={noop}
      addReply={noop}
      insertReplySuggestion={noop}
    />,
  );
}

describe('CommentThread comment id', () => {
  it('shows the id the CLI uses and copies it', () => {
    const writeText: Mock<WriteText> = vi.fn<WriteText>().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    renderThread('b24ad24a');
    fireEvent.click(screen.getByTitle('Copy comment ID'));

    expect(screen.getByTitle('Copy comment ID').textContent).toContain('b24ad24a');
    expect(writeText).toHaveBeenCalledWith('b24ad24a');
  });

  it("hides an optimistic comment's temporary id", () => {
    renderThread('temp-1727222400000');
    expect(screen.queryByTitle('Copy comment ID')).toBeNull();
  });
});

describe('CommentThread suggestions in replies', () => {
  const reply = (content: string): CommentReply => ({
    id: 2,
    uuid: 'r1',
    author: 'Claude',
    author_kind: AuthorKind.Agent,
    content,
    source_url: null,
    edited_at: null,
    created_at: '2026-09-25T00:01:00Z',
  });

  function renderReplying(overrides: Partial<Comment>, onInsert = vi.fn<(c: Comment) => void>()) {
    const noop = () => {};
    render(
      <CommentThread
        item={{ comment: { ...comment('c1'), ...overrides }, replies: [] }}
        editingComment={null}
        setEditingComment={noop}
        editComment={noop}
        resolveComment={noop}
        deleteComment={noop}
        deleteReply={noop}
        replyingTo="c1"
        setReplyingTo={noop}
        replyContent=""
        setReplyContent={noop}
        addReply={noop}
        insertReplySuggestion={onInsert}
      />,
    );
    return onInsert;
  }

  it('offers Insert suggestion on an added-side line comment', () => {
    const onInsert = renderReplying({});
    fireEvent.click(screen.getByRole('button', { name: 'Insert suggestion' }));
    expect(onInsert).toHaveBeenCalledWith(expect.objectContaining({ uuid: 'c1' }));
  });

  it('offers it on a commit message comment', () => {
    renderReplying({ target_type: CommentTargetType.CommitMessage, file_path: '' });
    expect(screen.getByRole('button', { name: 'Insert suggestion' })).toBeTruthy();
  });

  it('has nothing to suggest against on a removed line', () => {
    renderReplying({ line_type: LineType.Old });
    expect(screen.queryByRole('button', { name: 'Insert suggestion' })).toBeNull();
  });

  it("renders a reply's suggestion as a block, not raw fence text", () => {
    const noop = () => {};
    const { container } = render(
      <CommentThread
        item={{
          comment: comment('c1'),
          replies: [reply('How about this?\n\n```suggestion\nconst total = 2;\n```')],
        }}
        editingComment={null}
        setEditingComment={noop}
        editComment={noop}
        resolveComment={noop}
        deleteComment={noop}
        deleteReply={noop}
        replyingTo={null}
        setReplyingTo={noop}
        replyContent=""
        setReplyContent={noop}
        addReply={noop}
        insertReplySuggestion={noop}
      />,
    );
    const replyEl = container.querySelector('.comment-reply')!;
    expect(replyEl.querySelector('.reply-content')?.textContent).toBe('How about this?');
    expect(replyEl.querySelector('.suggestion-block')?.textContent).toContain('const total = 2;');
    expect(replyEl.textContent).not.toContain('```');
  });
});

describe('CommentThread edited marks', () => {
  it('marks an edited comment and an edited reply, and nothing else', () => {
    const noop = () => {};
    const reply = (uuid: string, edited_at: string | null): CommentReply => ({
      id: 2,
      uuid,
      author: 'Claude',
      author_kind: AuthorKind.Agent,
      content: 'done',
      source_url: null,
      edited_at,
      created_at: '2026-09-25T00:01:00Z',
    });
    render(
      <CommentThread
        item={{
          comment: { ...comment('c1'), edited_at: '2026-09-25 00:05:00' },
          replies: [reply('r1', '2026-09-25 00:06:00'), reply('r2', null)],
        }}
        editingComment={null}
        setEditingComment={noop}
        editComment={noop}
        resolveComment={noop}
        deleteComment={noop}
        deleteReply={noop}
        replyingTo={null}
        setReplyingTo={noop}
        replyContent=""
        setReplyContent={noop}
        addReply={noop}
        insertReplySuggestion={noop}
      />,
    );
    const marks = screen.getAllByText('(edited)');
    expect(marks.map((m) => m.getAttribute('title'))).toEqual([
      'Edited 2026-09-25 00:05:00 UTC',
      'Edited 2026-09-25 00:06:00 UTC',
    ]);
  });
});

describe('CommentThread reply actions', () => {
  const reply = (uuid: string, over: Partial<CommentReply> = {}): CommentReply => ({
    id: 2,
    uuid,
    author: 'You',
    author_kind: AuthorKind.Human,
    content: `text of ${uuid}`,
    source_url: null,
    edited_at: null,
    created_at: '2026-09-25T00:01:00Z',
    ...over,
  });

  function renderReplies(
    replies: CommentReply[],
    props: Partial<Parameters<typeof CommentThread>[0]> = {},
  ) {
    const noop = () => {};
    return render(
      <CommentThread
        item={{ comment: comment('c1'), replies }}
        editingComment={null}
        setEditingComment={noop}
        editComment={noop}
        resolveComment={noop}
        deleteComment={noop}
        deleteReply={noop}
        replyingTo={null}
        setReplyingTo={noop}
        replyContent=""
        setReplyContent={noop}
        addReply={noop}
        insertReplySuggestion={noop}
        {...props}
      />,
    );
  }

  const buttonsOf = (container: HTMLElement, i: number) =>
    [
      ...container
        .querySelectorAll('.comment-reply')
        [i].querySelectorAll('.reply-buttons :is(.edit-btn, .delete-btn)'),
    ].map((b) => b.textContent);

  it('offers Edit on all but mirrored replies, and Delete on any saved one', () => {
    const { container } = renderReplies([
      reply('r1'),
      reply('r2', { author: 'Claude', author_kind: AuthorKind.Agent }),
      reply('r3', { author: 'github:octocat', source_url: 'https://github.com/o/r/pull/1#x' }),
      reply('temp-1'),
    ]);
    expect(buttonsOf(container, 0)).toEqual(['Edit', 'Delete']);
    expect(buttonsOf(container, 1)).toEqual(['Edit', 'Delete']);
    expect(buttonsOf(container, 2)).toEqual(['Delete']);
    expect(buttonsOf(container, 3)).toEqual([]);
  });

  it("shows each saved reply's edited mark and id in its footer", () => {
    const { container } = renderReplies([
      reply('r1', { edited_at: '2026-09-25 00:02:00' }),
      reply('temp-1'),
    ]);
    const [saved, optimistic] = container.querySelectorAll('.comment-reply');
    const footer = saved.querySelector('.reply-buttons')!;
    expect(footer.querySelector('.edited-mark')).not.toBeNull();
    expect(footer.querySelector('.comment-id')?.textContent).toBe('r1');
    expect(optimistic.querySelector('.reply-buttons')).toBeNull();
  });

  it('starts an edit that includes the parent comment uuid', () => {
    const setEditingComment: Mock<CommentThreadProps['setEditingComment']> =
      vi.fn<CommentThreadProps['setEditingComment']>();
    const { container } = renderReplies([reply('r1')], { setEditingComment });
    fireEvent.click(container.querySelector('.reply-buttons .edit-btn')!);
    expect(setEditingComment).toHaveBeenCalledWith({
      uuid: 'r1',
      content: 'text of r1',
      replyOf: 'c1',
    });
  });

  it('replaces the reply with an edit box while editing it', () => {
    const editComment: Mock<CommentThreadProps['editComment']> =
      vi.fn<CommentThreadProps['editComment']>();
    const { container } = renderReplies([reply('r1'), reply('r2')], {
      editingComment: { uuid: 'r1', content: 'new words', replyOf: 'c1' },
      editComment,
    });
    const [first, second] = container.querySelectorAll('.comment-reply');
    expect(first.querySelector('textarea')?.value).toBe('new words');
    expect(first.querySelector('.reply-content')).toBeNull();
    expect(second.querySelector('textarea')).toBeNull();
    fireEvent.click(screen.getByText('Save'));
    expect(editComment).toHaveBeenCalled();
  });

  it('calls deleteReply with the comment uuid and the reply uuid', () => {
    const deleteReply: Mock<CommentThreadProps['deleteReply']> =
      vi.fn<CommentThreadProps['deleteReply']>();
    const { container } = renderReplies([reply('r1'), reply('r2')], { deleteReply });
    fireEvent.click(container.querySelectorAll('.comment-reply')[1].querySelector('.delete-btn')!);
    expect(deleteReply).toHaveBeenCalledWith('c1', 'r2');
  });
});
