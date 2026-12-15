import { describe, expect, it } from 'vitest';

import { fileTreeFromPaths } from '../lib/file-tree';

describe('fileTreeFromPaths', () => {
  it('groups files by folder, folders first, each level sorted', () => {
    const tree = fileTreeFromPaths([
      { path: 'z.ts' },
      { path: 'lib/b.ts' },
      { path: 'lib/a.ts' },
      { path: 'lib/sub/c.ts' },
      { path: 'app/d.ts' },
    ]);
    const outline = (entries: typeof tree): unknown[] =>
      entries.map((e) => (e.kind === 'folder' ? { [e.name]: outline(e.children ?? []) } : e.name));
    expect(outline(tree)).toEqual([
      { app: ['d.ts'] },
      { lib: [{ sub: ['c.ts'] }, 'a.ts', 'b.ts'] },
      'z.ts',
    ]);
  });

  it('gives folders their full path and files their own data', () => {
    const file = { path: 'lib/sub/c.ts', additions: 3 };
    const [lib] = fileTreeFromPaths([file]);
    expect(lib).toMatchObject({ kind: 'folder', path: 'lib' });
    const sub = lib.kind === 'folder' ? lib.children![0] : undefined;
    expect(sub).toMatchObject({ kind: 'folder', path: 'lib/sub' });
    const leaf = sub?.kind === 'folder' ? sub.children![0] : undefined;
    expect(leaf).toEqual({ kind: 'file', name: 'c.ts', path: 'lib/sub/c.ts', file });
  });
});
