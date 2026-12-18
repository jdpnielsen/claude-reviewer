'use client';

import { UnstyledButton } from '@mantine/core';
import { ChevronDown, File, Folder, FolderOpen } from 'lucide-react';
import type { ReactNode } from 'react';

import classes from './FileTree.module.css';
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
          <UnstyledButton
            key={`folder-${entry.path}`}
            className={classes.folder}
            aria-expanded={open}
            onClick={() => onToggleFolder(entry.path)}
            style={{ paddingLeft }}
          >
            <ChevronDown size={12} className={classes.chevron} />
            {open ? <FolderOpen size={14} /> : <Folder size={14} />}
            <span className={classes.name} title={entry.name}>
              {entry.name}
            </span>
          </UnstyledButton>,
          ...(open && entry.children ? rows(entry.children, depth + 1) : []),
        ];
      }
      return [
        <UnstyledButton
          key={entry.path}
          className={classes.file}
          aria-current={isFileActive(entry.path) || undefined}
          onClick={() => onSelectFile(entry)}
          style={{ paddingLeft }}
        >
          <File size={14} />
          {entry.folder ? (
            <span className={classes.name} title={entry.path}>
              <span className={classes.fileName}>{entry.name}</span>
              <span className={classes.folderPath}>{entry.folder}</span>
            </span>
          ) : (
            <span className={classes.name}>{entry.name}</span>
          )}
          {renderFileMeta?.(entry.file)}
        </UnstyledButton>,
      ];
    });

  return <>{rows(entries, 0)}</>;
}
