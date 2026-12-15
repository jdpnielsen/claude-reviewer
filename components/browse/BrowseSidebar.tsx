'use client';

import { Badge, Button, Divider, Group, Paper, Stack, Text, Title } from '@mantine/core';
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
      <Paper withBorder radius="md" p="md" bg="var(--gh-canvas-subtle)">
        <Group justify="space-between" mb="xs">
          <Title order={3} fz="sm" c="dimmed">
            Files
          </Title>
          <Button size="compact-xs" variant="default" c="dimmed" onClick={onChangeRepo}>
            Change
          </Button>
        </Group>
        <Text fz="sm" c="var(--gh-accent-fg)">
          {repoPath.split('/').pop()}
        </Text>
        <Divider my="sm" />
        <Stack gap={0}>
          {tree && (
            <FileTree
              entries={[toFileTreeEntry(tree)]}
              isFolderOpen={(path) => expandedFolders.has(path)}
              onToggleFolder={onToggleFolder}
              isFileActive={(path) => path === selectedFile}
              onSelectFile={({ path }) => onSelectFile(path)}
              renderFileMeta={(node) =>
                (node.conversationCount ?? 0) > 0 && (
                  <Badge
                    size="xs"
                    color="green"
                    radius="xl"
                    ml="auto"
                    leftSection={<MessageSquare size={10} />}
                    aria-label={`${node.conversationCount} conversations`}
                  >
                    {node.conversationCount}
                  </Badge>
                )
              }
            />
          )}
        </Stack>
      </Paper>
    </aside>
  );
}
