'use client';

import { Paper, Stack, Text, Title } from '@mantine/core';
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
      <Paper withBorder radius="md" p="md" mb="md" bg="var(--gh-canvas-subtle)">
        <Title order={3} fz="sm" c="dimmed" mb="sm">
          Files Changed ({files.length})
        </Title>
        <Stack gap={0}>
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
              <Text span ff="monospace" fz="xs">
                <Text span inherit c="var(--gh-success-fg)">
                  +{file.additions}
                </Text>
                <Text span inherit c="var(--gh-danger-fg)" ml={4}>
                  -{file.deletions}
                </Text>
              </Text>
            )}
          />
        </Stack>
      </Paper>
    </aside>
  );
}
