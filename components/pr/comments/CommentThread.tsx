'use client';

import { Box, Button, Group, Text } from '@mantine/core';

import AuthorBadge from './AuthorBadge';
import CommentBody from './CommentBody';
import CommentEditForm from './CommentEditForm';
import CommentReply from './CommentReply';
import classes from './CommentThread.module.css';
import { useCommentThreadContext } from './CommentThreadContext';
import EditedMark from './EditedMark';
import ReplyForm from './ReplyForm';
import ResolutionModeBadge from './ResolutionModeBadge';
import type { CommentWithReplies } from '@/app/prs/[id]/types';
import { canSuggestOn } from '@/app/prs/[id]/utils';
import { ACTION_PROPS, DELETE_PROPS } from '@/components/shared/ui/actionProps';
import CopyableText from '@/components/shared/ui/CopyableText';
import { AuthorKind } from '@/lib/enum';
import { isMirroredAuthor } from '@/lib/mirrored-author';

export interface CommentThreadProps {
  item: CommentWithReplies;
}

// A comment with its replies, actions and reply form. The edit and reply
// state comes from CommentThreadContext.
export default function CommentThread({ item: { comment: c, replies } }: CommentThreadProps) {
  const {
    editingComment,
    setEditingComment,
    editComment,
    insertEditSuggestion,
    resolveComment,
    deleteComment,
    replyingTo,
    setReplyingTo,
  } = useCommentThreadContext();

  // The inline-comment class is for the rules in globals.css that fit a
  // thread into a conversation row or a commit's comment list.
  return (
    <Box className={`inline-comment ${classes.thread}`} data-resolved={c.resolved || undefined}>
      {editingComment?.uuid === c.uuid ? (
        <CommentEditForm
          editing={editingComment}
          setEditing={setEditingComment}
          save={editComment}
          onInsertSuggestion={canSuggestOn(c) ? () => insertEditSuggestion(c) : undefined}
        />
      ) : (
        <>
          {(c.author_kind === AuthorKind.Agent || isMirroredAuthor(c.author)) && (
            <Box mb="xs">
              <AuthorBadge comment={c} />
            </Box>
          )}
          <ResolutionModeBadge mode={c.resolution_mode} as="div" />
          <CommentBody content={c.content} filePath={c.file_path} className={classes.content} />
          <Group gap="xs">
            {replies.length === 0 && (
              <Button
                {...ACTION_PROPS}
                onClick={() =>
                  setEditingComment({
                    uuid: c.uuid,
                    content: c.content,
                    resolutionMode: c.resolution_mode,
                  })
                }
              >
                Edit
              </Button>
            )}
            <Button {...ACTION_PROPS} onClick={() => resolveComment(c.uuid, !c.resolved)}>
              {c.resolved ? 'Unresolve' : 'Resolve'}
            </Button>
            <Button {...DELETE_PROPS} onClick={() => deleteComment(c.uuid, replies.length)}>
              Delete
            </Button>
            {c.edited_at && <EditedMark at={c.edited_at} />}
            {/* The id `claude-reviewer comments` prints, so the reviewer can
                point Claude at this thread without quoting it. An optimistic
                comment's temporary id means nothing to the CLI yet. */}
            {!c.uuid.startsWith('temp-') && (
              <Text span ml="auto" ff="monospace" fz="xs" c="dimmed">
                <CopyableText text={c.uuid} title="Copy comment ID">
                  {c.uuid}
                </CopyableText>
              </Text>
            )}
          </Group>
          {replies.length > 0 && (
            <Box className={classes.replies}>
              {replies.map((r) => (
                <CommentReply key={r.uuid} comment={c} reply={r} />
              ))}
            </Box>
          )}
          {replyingTo === c.uuid ? (
            <ReplyForm comment={c} />
          ) : (
            <Button {...ACTION_PROPS} mt="xs" onClick={() => setReplyingTo(c.uuid)}>
              Reply
            </Button>
          )}
        </>
      )}
    </Box>
  );
}
