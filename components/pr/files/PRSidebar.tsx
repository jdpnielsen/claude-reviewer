'use client';

import type { Dispatch, SetStateAction } from 'react';

import type { FileInfo } from '@/app/prs/[id]/types';
import FileTree from '@/components/shared/FileTree';
import { fileTreeFromPaths } from '@/lib/file-tree';

interface PRSidebarProps {
  files: FileInfo[];
  expandedFiles: Set<string>;
  collapsedFolders: Set<string>;
  setCollapsedFolders: Dispatch<SetStateAction<Set<string>>>;
  toggleFile: (path: string) => void;
  scrollToDiff: (path: string) => void;
}

export default function PRSidebar({
  files,
  expandedFiles,
  collapsedFolders,
  setCollapsedFolders,
  toggleFile,
  scrollToDiff,
}: PRSidebarProps) {
  const toggleFolder = (path: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  return (
    <aside className="pr-sidebar">
      <div className="sidebar-section">
        <h3>Files Changed ({files.length})</h3>
        <div className="file-list">
          <FileTree
            entries={fileTreeFromPaths(files)}
            isFolderOpen={(path) => !collapsedFolders.has(path)}
            onToggleFolder={toggleFolder}
            isFileActive={(path) => expandedFiles.has(path)}
            onSelectFile={({ path }) => {
              if (!expandedFiles.has(path)) {
                toggleFile(path);
              }
              scrollToDiff(path);
            }}
            renderFileMeta={(file) => (
              <span className="file-stats">
                <span className="additions">+{file.additions}</span>
                <span className="deletions">-{file.deletions}</span>
              </span>
            )}
          />
        </div>
      </div>
    </aside>
  );
}
