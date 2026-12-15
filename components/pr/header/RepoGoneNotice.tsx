import { Alert, Code } from '@mantine/core';

// Shown when a PR's repo_path no longer exists. Not dismissible: it
// describes a standing condition of the PR (half its actions are disabled).
export default function RepoGoneNotice({ repoPath, prUuid }: { repoPath: string; prUuid: string }) {
  return (
    <Alert color="red" mb="md">
      This PR&apos;s repository is no longer at <Code>{repoPath}</Code> - most likely a worktree
      that has since been removed. Showing the last stored diff; syncing, per-commit views and AI
      review need the checkout back. If the branch is still in another checkout,{' '}
      <Code>claude-reviewer update {prUuid} --repo &lt;path&gt;</Code> moves the PR there; otherwise
      use <strong>Delete</strong> to clear it out.
    </Alert>
  );
}
