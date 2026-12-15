import { Badge } from '@mantine/core';
import { Bot, GitPullRequest } from 'lucide-react';

import type { Comment } from '@/app/prs/[id]/types';
import { AuthorKind } from '@/lib/enum';
import { GITHUB_AUTHOR_PREFIX, isMirroredAuthor } from '@/lib/mirrored-author';

// Marks a comment that isn't the reviewer's own: one an agent wrote (an AI
// review, or `claude-reviewer comment`), or one mirrored from a GitHub PR -
// linked back to it, since that's where answering it reaches its author.
// Renders nothing for the local reviewer's comment - that's the default, and
// labelling every one would be noise.
export default function AuthorBadge({
  comment,
}: {
  comment: Pick<Comment, 'author' | 'author_kind'> & Partial<Pick<Comment, 'source_url'>>;
}) {
  if (isMirroredAuthor(comment.author)) {
    const login = comment.author!.slice(GITHUB_AUTHOR_PREFIX.length);
    const isBot = comment.author_kind === AuthorKind.Agent;
    // Neutral gray rather than the agent green, as a copy of someone else's
    // comment.
    const badge = {
      ...BADGE_PROPS,
      color: 'gray',
      c: 'var(--gh-fg)',
      leftSection: isBot ? <Bot size={12} /> : <GitPullRequest size={12} />,
      children: `${login} · GitHub`,
    };
    return comment.source_url ? (
      <Badge
        {...badge}
        component="a"
        href={comment.source_url}
        target="_blank"
        rel="noopener noreferrer"
        title="Mirrored from GitHub - open the original"
        style={{ cursor: 'pointer' }}
        // The badge sits inside ThreadRow's clickable header; following the
        // link shouldn't also toggle the thread.
        onClick={(e) => e.stopPropagation()}
      />
    ) : (
      <Badge {...badge} title="Mirrored from GitHub" />
    );
  }
  if (comment.author_kind !== AuthorKind.Agent) return null;
  return (
    <Badge
      {...BADGE_PROPS}
      color="green"
      leftSection={<Bot size={12} />}
      title="Written by an AI agent"
    >
      {comment.author ?? 'AI'} · AI review
    </Badge>
  );
}

const BADGE_PROPS = { variant: 'light', radius: 'xl', tt: 'none', fw: 500 } as const;
