// A one-line preview of a comment, for a collapsed thread.
export function firstLineOf(content: string) {
  return content.split('\n')[0].slice(0, 120);
}
