import { Paper, Text } from '@mantine/core';

import CommitTaggedThread from '../CommitTaggedThread';
import type { Comment, CommentWithReplies, CommitInfo } from '@/app/prs/[id]/types';

// Above a file's cumulative diff: comments made against one commit's diff
// whose line couldn't be matched in this one. Renders nothing when there are
// none.
export default function UnmatchedCommitComments({
  items,
  commits,
  prId,
  onJumpToComment,
}: {
  items: CommentWithReplies[];
  commits: CommitInfo[];
  prId: string;
  onJumpToComment: (comment: Comment) => void;
}) {
  if (items.length === 0) return null;
  return (
    <Paper withBorder radius="md" p="sm" mx="md" mt="sm" bg="var(--gh-canvas)">
      <Text fz="xs" c="dimmed" mb="sm">
        Comments on individual commits ({items.length}) - made against a single commit&apos;s diff,
        and their line couldn&apos;t be confidently matched to this one
      </Text>
      {items.map((item) => (
        <CommitTaggedThread
          key={item.comment.uuid}
          item={item}
          commits={commits}
          prId={prId}
          onJumpToComment={onJumpToComment}
          placement="unmatched"
        />
      ))}
    </Paper>
  );
}
