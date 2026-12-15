'use client';

import { ChevronDown, File, Folder, FolderOpen } from 'lucide-react';
import type { ReactNode } from 'react';

import type { FileTreeEntry, FileTreeFile } from '@/lib/file-tree';

interface FileTreeProps<F> {
  entries: FileTreeEntry<F>[];
  isFolderOpen: (path: string) => boolean;
  onToggleFolder: (path: string) => void;
  isFileActive: (path: string) => boolean;
  onSelectFile: (entry: FileTreeFile<F>) => void;
  // Shown at the end of a file's row, such as its line counts.
  renderFileMeta?: (file: F) => ReactNode;
}

// Folders and files as an indented list of buttons. A folder's button
// opens and closes it; its children are listed only while it is open.
export default function FileTree<F>({
  entries,
  isFolderOpen,
  onToggleFolder,
  isFileActive,
  onSelectFile,
  renderFileMeta,
}: FileTreeProps<F>) {
  const rows = (level: FileTreeEntry<F>[], depth: number): ReactNode[] =>
    level.flatMap((entry) => {
      const paddingLeft = `${depth * 12 + 8}px`;
      if (entry.kind === 'folder') {
        const open = isFolderOpen(entry.path);
        return [
          <button
            key={`folder-${entry.path}`}
            className={`folder-item${open ? '' : ' collapsed'}`}
            onClick={() => onToggleFolder(entry.path)}
            style={{ paddingLeft }}
          >
            <ChevronDown size={12} className="folder-icon" />
            {open ? <FolderOpen size={14} /> : <Folder size={14} />}
            <span>{entry.name}</span>
          </button>,
          ...(open && entry.children ? rows(entry.children, depth + 1) : []),
        ];
      }
      return [
        <button
          key={entry.path}
          className={`file-item${isFileActive(entry.path) ? ' active' : ''}`}
          onClick={() => onSelectFile(entry)}
          style={{ paddingLeft }}
        >
          <File size={14} />
          <span className="file-name">{entry.name}</span>
          {renderFileMeta?.(entry.file)}
        </button>,
      ];
    });

  return <>{rows(entries, 0)}</>;
}
