import { Paper, Text } from '@mantine/core';

import classes from './WhitespaceHiddenComments.module.css';
import type { CommentWithReplies } from '@/app/prs/[id]/types';
import CollapsibleCommentThread from '@/components/pr/comments/CollapsibleCommentThread';

// Above a file's diff while whitespace is hidden: the comments on lines that
// are not in the diff, because they differ only in whitespace. Renders
// nothing when there are none.
export default function WhitespaceHiddenComments({ items }: { items: CommentWithReplies[] }) {
  if (items.length === 0) return null;
  return (
    <Paper withBorder radius="md" p="sm" mx="md" mt="sm" bg="var(--gh-canvas)">
      <Text fz="xs" c="dimmed" mb="sm">
        Comments on lines hidden with whitespace changes ({items.length}) - show whitespace changes
        (¶ in the toolbar) to see them in place
      </Text>
      {items.map((item) => (
        <div key={item.comment.uuid} className={classes.thread}>
          <CollapsibleCommentThread item={item} />
        </div>
      ))}
    </Paper>
  );
}
