// The rows of a FileTree: folders, whose children are undefined until they
// are loaded, and files, which carry the caller's own data for the file.
export interface FileTreeFolder<F> {
  kind: 'folder';
  name: string;
  path: string;
  children?: FileTreeEntry<F>[];
}

export interface FileTreeFile<F> {
  kind: 'file';
  name: string;
  path: string;
  file: F;
}

export type FileTreeEntry<F> = FileTreeFolder<F> | FileTreeFile<F>;

// Groups files by the folders in their paths. Each level lists its folders
// by name, then its files by path.
export function fileTreeFromPaths<F extends { path: string }>(files: F[]): FileTreeEntry<F>[] {
  const root: FileTreeFolder<F> = { kind: 'folder', name: '', path: '', children: [] };
  const folders = new Map<string, FileTreeFolder<F>>([['', root]]);

  for (const file of files) {
    const parts = file.path.split('/');
    let parent = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const path = parts.slice(0, i + 1).join('/');
      let folder = folders.get(path);
      if (!folder) {
        folder = { kind: 'folder', name: parts[i], path, children: [] };
        folders.set(path, folder);
        parent.children!.push(folder);
      }
      parent = folder;
    }
    parent.children!.push({ kind: 'file', name: parts[parts.length - 1], path: file.path, file });
  }

  for (const folder of folders.values()) {
    folder.children!.sort((a, b) =>
      a.kind !== b.kind
        ? a.kind === 'folder'
          ? -1
          : 1
        : a.kind === 'folder'
          ? a.name.localeCompare(b.name)
          : a.path.localeCompare(b.path),
    );
  }
  return root.children!;
}
