'use client';

import { Group, Paper, SegmentedControl, Stack, Text, Title, VisuallyHidden } from '@mantine/core';
import { useLocalStorage } from '@mantine/hooks';
import { FolderTree, List, ListTree } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

import type { FileInfo } from '@/app/prs/[id]/types';
import FileTree from '@/components/shared/FileTree';
import { FileListMode } from '@/lib/enum';
import { compactFolders, fileListFromPaths, fileTreeFromPaths } from '@/lib/file-tree';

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
  // How the files are listed (see FileListMode), kept across PRs and visits.
  const [mode, setMode] = useLocalStorage<FileListMode>({
    key: 'claude-reviewer-file-list-mode',
    defaultValue: FileListMode.Tree,
  });
  const entries =
    mode === FileListMode.List
      ? fileListFromPaths(files)
      : mode === FileListMode.Compact
        ? compactFolders(fileTreeFromPaths(files))
        : fileTreeFromPaths(files);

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
        <Group justify="space-between" wrap="nowrap" mb="sm">
          <Title order={3} fz="sm" c="dimmed">
            Files Changed ({files.length})
          </Title>
          <SegmentedControl
            size="xs"
            aria-label="List files"
            value={mode}
            onChange={(value) => setMode(value as FileListMode)}
            data={MODES.map(({ value, label, Icon }) => ({
              value,
              label: (
                <span title={label}>
                  <Icon size={14} aria-hidden style={{ display: 'block' }} />
                  <VisuallyHidden>{label}</VisuallyHidden>
                </span>
              ),
            }))}
          />
        </Group>
        <Stack gap={0}>
          <FileTree
            entries={entries}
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

const MODES = [
  { value: FileListMode.Tree, label: 'By folder', Icon: FolderTree },
  { value: FileListMode.Compact, label: 'Compact folders', Icon: ListTree },
  { value: FileListMode.List, label: 'By path', Icon: List },
] as const;
