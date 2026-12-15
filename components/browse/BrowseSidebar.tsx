'use client';

import { MessageSquare } from 'lucide-react';

import type { TreeNode } from '@/app/browse/types';
import FileTree from '@/components/shared/FileTree';
import type { FileTreeEntry } from '@/lib/file-tree';

interface BrowseSidebarProps {
  repoPath: string;
  tree: TreeNode | null;
  expandedFolders: Set<string>;
  selectedFile: string | null;
  onToggleFolder: (path: string) => void;
  onSelectFile: (path: string) => void;
  onChangeRepo: () => void;
}

// Keeps the order the file API returns.
function toFileTreeEntry(node: TreeNode): FileTreeEntry<TreeNode> {
  return node.type === 'directory'
    ? {
        kind: 'folder',
        name: node.name,
        path: node.path,
        children: node.children?.map(toFileTreeEntry),
      }
    : { kind: 'file', name: node.name, path: node.path, file: node };
}

export default function BrowseSidebar({
  repoPath,
  tree,
  expandedFolders,
  selectedFile,
  onToggleFolder,
  onSelectFile,
  onChangeRepo,
}: BrowseSidebarProps) {
  return (
    <aside className="browse-sidebar">
      <div className="sidebar-section">
        <div className="sidebar-header">
          <h3>Files</h3>
          <button className="change-repo-btn" onClick={onChangeRepo}>
            Change
          </button>
        </div>
        <div className="repo-path-display">{repoPath.split('/').pop()}</div>
        <div className="file-list">
          {tree && (
            <FileTree
              entries={[toFileTreeEntry(tree)]}
              isFolderOpen={(path) => expandedFolders.has(path)}
              onToggleFolder={onToggleFolder}
              isFileActive={(path) => path === selectedFile}
              onSelectFile={({ path }) => onSelectFile(path)}
              renderFileMeta={(node) =>
                (node.conversationCount ?? 0) > 0 && (
                  <span className="conversation-badge">
                    <MessageSquare size={10} />
                    {node.conversationCount}
                  </span>
                )
              }
            />
          )}
        </div>
      </div>
    </aside>
  );
}
