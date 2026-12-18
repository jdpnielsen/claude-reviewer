import { describe, expect, it } from 'vitest';

import { compactFolders, fileListFromPaths, fileTreeFromPaths } from '../lib/file-tree';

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

describe('compactFolders', () => {
  const outline = (entries: ReturnType<typeof fileTreeFromPaths>): unknown[] =>
    entries.map((e) =>
      e.kind === 'folder' ? { [`${e.name} (${e.path})`]: outline(e.children ?? []) } : e.name,
    );

  it('merges a chain of folders that each contain one folder', () => {
    const tree = compactFolders(
      fileTreeFromPaths([
        { path: 'apps/frontend/app/components/ApiKeys/ApiKeys.tsx' },
        { path: 'apps/frontend/app/components/ApiKeys/index.ts' },
      ]),
    );
    expect(outline(tree)).toEqual([
      {
        'apps/frontend/app/components/ApiKeys (apps/frontend/app/components/ApiKeys)': [
          'ApiKeys.tsx',
          'index.ts',
        ],
      },
    ]);
  });

  it('stops at a folder with more than one child, and compacts below it', () => {
    const tree = compactFolders(
      fileTreeFromPaths([
        { path: 'lib/a.ts' },
        { path: 'lib/x/y/b.ts' },
        { path: 'src/one/c.ts' },
        { path: 'src/two/d.ts' },
      ]),
    );
    expect(outline(tree)).toEqual([
      { 'lib (lib)': [{ 'x/y (lib/x/y)': ['b.ts'] }, 'a.ts'] },
      { 'src (src)': [{ 'one (src/one)': ['c.ts'] }, { 'two (src/two)': ['d.ts'] }] },
    ]);
  });

  it('keeps a folder that contains a single file', () => {
    const tree = compactFolders(fileTreeFromPaths([{ path: 'lib/a.ts' }]));
    expect(outline(tree)).toEqual([{ 'lib (lib)': ['a.ts'] }]);
  });
});

describe('fileListFromPaths', () => {
  it('lists files by path, each with the folder it is in', () => {
    const readme = { path: 'README.md' };
    const d = { path: 'app/d.ts' };
    const c = { path: 'lib/sub/c.ts' };
    expect(fileListFromPaths([c, readme, d])).toEqual([
      { kind: 'file', name: 'd.ts', path: 'app/d.ts', file: d, folder: 'app' },
      { kind: 'file', name: 'c.ts', path: 'lib/sub/c.ts', file: c, folder: 'lib/sub' },
      { kind: 'file', name: 'README.md', path: 'README.md', file: readme },
    ]);
  });
});
