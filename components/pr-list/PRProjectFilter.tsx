import { Select } from '@mantine/core';
import { FolderGit2 } from 'lucide-react';

import type { Project } from '@/lib/queries/prs';

// The project dropdown above the PR list. `value` is a project's path, or
// null for every project. Two projects with the same directory name are
// labelled with their paths.
export default function PRProjectFilter({
  projects,
  value,
  onChange,
}: {
  projects: Project[];
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const nameCounts = new Map<string, number>();
  for (const project of projects) {
    nameCounts.set(project.name, (nameCounts.get(project.name) ?? 0) + 1);
  }
  const data = projects.map((project) => ({
    value: project.path,
    label: (nameCounts.get(project.name) ?? 0) > 1 ? project.path : project.name,
  }));

  return (
    <Select
      aria-label="Project"
      placeholder="All projects"
      data={data}
      value={value}
      onChange={onChange}
      clearable
      searchable
      nothingFoundMessage="No matching project"
      leftSection={<FolderGit2 size={16} />}
      w={220}
    />
  );
}
