/**
 * A Map with at most `max` entries. Setting a new key when it is full removes
 * the entry that was least recently read or set.
 */
export class BoundedCache<V> {
  private readonly entries = new Map<string, V>();
  private readonly max: number;

  constructor(max: number) {
    this.max = max;
  }

  get(key: string): V | undefined {
    const value = this.entries.get(key);
    if (value !== undefined) {
      this.entries.delete(key);
      this.entries.set(key, value);
    }
    return value;
  }

  set(key: string, value: V): void {
    this.entries.delete(key);
    if (this.entries.size >= this.max) {
      const oldest = this.entries.keys().next();
      if (!oldest.done) this.entries.delete(oldest.value);
    }
    this.entries.set(key, value);
  }
}

/**
 * Whether `ref` is a full commit SHA (SHA-1 or SHA-256). A git result read for
 * full SHAs can be cached: a branch name or an abbreviated SHA can come to
 * name another commit, and a full SHA can't.
 */
export function isFullSha(ref: string): boolean {
  return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(ref);
}
