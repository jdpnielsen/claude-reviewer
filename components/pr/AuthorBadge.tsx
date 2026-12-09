import { Bot, GitPullRequest } from 'lucide-react';

import type { Comment } from '@/app/prs/[id]/types';
import { AuthorKind } from '@/lib/enum';

// `claude-reviewer mirror` registers every GitHub user it copies a comment
// from as "github:<login>" - the one marker both the CLI and this UI read to
// tell a mirrored comment from one written here.
export const GITHUB_AUTHOR_PREFIX = 'github:';

export function isMirroredAuthor(author: string | null | undefined): boolean {
  return Boolean(author?.toLowerCase().startsWith(GITHUB_AUTHOR_PREFIX));
}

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
    const label = (
      <>
        {isBot ? <Bot size={12} /> : <GitPullRequest size={12} />}
        {login} · GitHub
      </>
    );
    return comment.source_url ? (
      <a
        className="author-badge author-badge-github"
        href={comment.source_url}
        target="_blank"
        rel="noopener noreferrer"
        title="Mirrored from GitHub - open the original"
        // The badge sits inside ThreadRow's clickable header; following the
        // link shouldn't also toggle the thread.
        onClick={(e) => e.stopPropagation()}
      >
        {label}
      </a>
    ) : (
      <span className="author-badge author-badge-github" title="Mirrored from GitHub">
        {label}
      </span>
    );
  }
  if (comment.author_kind !== AuthorKind.Agent) return null;
  return (
    <span className="author-badge" title="Written by an AI agent">
      <Bot size={12} />
      {comment.author ?? 'AI'} · AI review
    </span>
  );
}
