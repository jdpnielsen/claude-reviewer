'use client';

import { useState } from 'react';

import { buildContextUrl, contextFileKey } from '@/app/prs/[id]/utils';
import { apiClient } from '@/lib/api-client';

// Unchanged lines fetched around a diff's hunks, and which large diffs are
// shown past MAX_LINES_DEFAULT.
export interface ContextLines {
  // Lines fetched per hunk and direction, keyed by contextCacheKey(...).
  expandedContext: Map<string, string[]>;
  // The contextCacheKey(...) keys with a fetch in flight.
  loadingContext: Set<string>;
  fetchContext: (filePath: string, startLine: number, endLine: number, key: string) => void;
  // How many lines a file has at the displayed commit, once a context
  // response has said so; null until then. A diff only describes the parts
  // that changed, so this is the only thing that tells the expand-down
  // control where a file ends.
  fileLineCount: (filePath: string) => number | null;
  showsAllLines: (filePath: string) => boolean;
  showAllLines: (filePath: string) => void;
}

export function useContextLines(prId: string, displayedCommitSha: string | null): ContextLines {
  const [expandedContext, setExpandedContext] = useState<Map<string, string[]>>(new Map());
  const [loadingContext, setLoadingContext] = useState<Set<string>>(new Set());
  const [fileLineCounts, setFileLineCounts] = useState<Map<string, number>>(new Map());
  const [allLinesFiles, setAllLinesFiles] = useState<Set<string>>(new Set());

  const fetchContext = async (
    filePath: string,
    startLine: number,
    endLine: number,
    key: string,
  ) => {
    if (loadingContext.has(key)) return;

    setLoadingContext((prev) => new Set(prev).add(key));
    try {
      const contextData = await apiClient.get<{ lines: string[]; totalLines: number }>(
        buildContextUrl(prId, filePath, startLine, endLine, displayedCommitSha),
      );
      setExpandedContext((prev) => {
        const next = new Map(prev);
        const existing = next.get(key) || [];
        next.set(key, [...existing, ...contextData.lines]);
        return next;
      });
      setFileLineCounts((prev) =>
        new Map(prev).set(contextFileKey(displayedCommitSha, filePath), contextData.totalLines),
      );
    } catch (e) {
      console.error('Failed to fetch context:', e);
    } finally {
      setLoadingContext((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  return {
    expandedContext,
    loadingContext,
    fetchContext,
    fileLineCount: (filePath) =>
      fileLineCounts.get(contextFileKey(displayedCommitSha, filePath)) ?? null,
    showsAllLines: (filePath) => allLinesFiles.has(filePath),
    showAllLines: (filePath) => setAllLinesFiles((prev) => new Set(prev).add(filePath)),
  };
}
