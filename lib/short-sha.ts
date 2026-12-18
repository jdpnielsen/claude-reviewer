// A commit's short SHA: its first 7 characters, as GitHub shows it. git's own
// %h and `rev-parse --short` return more characters in a large repository, so
// the app uses this instead, for one length everywhere.
export const SHORT_SHA_LENGTH = 7;

export function shortSha(sha: string): string {
  return sha.slice(0, SHORT_SHA_LENGTH);
}
