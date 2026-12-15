'use client';

import { useState } from 'react';

function without(set: Set<string>, path: string) {
  const next = new Set(set);
  next.delete(path);
  return next;
}

// Which file cards on the Files tab are open. A file the user explicitly
// collapsed stays collapsed, one they explicitly opened stays open, and any
// other falls back to isExpandedByDefault.
export function useFileExpansion(isExpandedByDefault: (path: string) => boolean) {
  const [expandedFiles, setExpandedFiles] = useState<Set<string>>(new Set());
  const [collapsedFiles, setCollapsedFiles] = useState<Set<string>>(new Set());

  const isExpanded = (path: string) => {
    if (collapsedFiles.has(path)) return false;
    if (expandedFiles.has(path)) return true;
    return isExpandedByDefault(path);
  };

  const expand = (path: string) => {
    setExpandedFiles((prev) => new Set(prev).add(path));
    setCollapsedFiles((prev) => without(prev, path));
  };

  const collapse = (path: string) => {
    setCollapsedFiles((prev) => new Set(prev).add(path));
    setExpandedFiles((prev) => without(prev, path));
  };

  return {
    isExpanded,
    expand,
    toggle: (path: string) => (isExpanded(path) ? collapse(path) : expand(path)),
    expandAll: (paths: string[]) => {
      setExpandedFiles(new Set(paths));
      setCollapsedFiles(new Set());
    },
    collapseAll: (paths: string[]) => {
      setExpandedFiles(new Set());
      setCollapsedFiles(new Set(paths));
    },
    // Starts a fresh view with `paths` open, dropping manual collapses.
    reset: (paths: string[]) => {
      setExpandedFiles(new Set(paths));
      setCollapsedFiles(new Set());
    },
  };
}
