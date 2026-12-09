// `claude-reviewer mirror` registers every GitHub user it copies a comment
// from as "github:<login>". The CLI and the web UI both use this prefix to
// tell a mirrored comment from one written here.
export const GITHUB_AUTHOR_PREFIX = 'github:';

export function isMirroredAuthor(author: string | null | undefined): boolean {
  return Boolean(author?.toLowerCase().startsWith(GITHUB_AUTHOR_PREFIX));
}
