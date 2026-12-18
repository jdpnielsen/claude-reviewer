'use client';

import { Anchor, Box, Button, Group, Text } from '@mantine/core';

import CommentBody from './CommentBody';
import CommentEditForm from './CommentEditForm';
import classes from './CommentReply.module.css';
import { useCommentThreadContext } from './CommentThreadContext';
import EditedMark from './EditedMark';
import type { Comment, CommentReply as Reply } from '@/app/prs/[id]/types';
import { canSuggestOn } from '@/app/prs/[id]/utils';
import { ACTION_PROPS, DELETE_PROPS } from '@/components/shared/ui/actionProps';
import CopyableText from '@/components/shared/ui/CopyableText';
import { AuthorKind } from '@/lib/enum';

// One reply in a CommentThread.
export default function CommentReply({ comment, reply }: { comment: Comment; reply: Reply }) {
  const { editingComment, setEditingComment, editComment, insertEditSuggestion, deleteReply } =
    useCommentThreadContext();
  const isAgent = reply.author_kind === AuthorKind.Agent;
  return (
    <Box
      component="article"
      aria-label={`Reply from ${reply.author}`}
      className={classes.reply}
      data-agent={isAgent || undefined}
    >
      {/* A mirrored reply's author links back to it on GitHub, where
          answering it actually reaches its author. */}
      {reply.source_url ? (
        <Anchor
          className={classes.author}
          href={reply.source_url}
          target="_blank"
          rel="noopener noreferrer"
          title="View on GitHub"
        >
          {reply.author}:
        </Anchor>
      ) : (
        <Text span className={classes.author}>
          {reply.author}:
        </Text>
      )}
      {editingComment?.uuid === reply.uuid ? (
        <CommentEditForm
          editing={editingComment}
          setEditing={setEditingComment}
          save={editComment}
          onInsertSuggestion={
            canSuggestOn(comment) ? () => insertEditSuggestion(comment) : undefined
          }
        />
      ) : (
        <>
          {/* A reply can carry a suggestion too - usually a revised take on
              one earlier in the thread. */}
          <CommentBody
            content={reply.content}
            filePath={comment.file_path}
            className={classes.content}
          />
          {/* A footer like the comment's. An optimistic reply's temporary id
              means nothing to the server yet. */}
          {!reply.uuid.startsWith('temp-') && (
            <Group gap="xs" mt={6}>
              {/* A mirrored reply is a copy of a GitHub comment, so it's
                  edited on GitHub; an edit here would no longer match it.
                  Deleting any reply is fine. */}
              {!reply.source_url && (
                <Button
                  {...ACTION_PROPS}
                  onClick={() =>
                    setEditingComment({
                      uuid: reply.uuid,
                      content: reply.content,
                      replyOf: comment.uuid,
                    })
                  }
                >
                  Edit
                </Button>
              )}
              <Button {...DELETE_PROPS} onClick={() => deleteReply(comment.uuid, reply.uuid)}>
                Delete
              </Button>
              {reply.edited_at && <EditedMark at={reply.edited_at} />}
              <Text span ml="auto" ff="monospace" fz="xs" c="dimmed">
                <CopyableText text={reply.uuid} title="Copy reply ID">
                  {reply.uuid}
                </CopyableText>
              </Text>
            </Group>
          )}
        </>
      )}
    </Box>
  );
}
