import Notice from '@/components/shared/ui/Notice';

// Shown when a PR's repo_path no longer exists. Not dismissible: it
// describes a standing condition of the PR (half its actions are disabled).
export default function RepoGoneNotice({ repoPath, prUuid }: { repoPath: string; prUuid: string }) {
  return (
    <Notice tone="danger">
      This PR&apos;s repository is no longer at <code>{repoPath}</code> - most likely a worktree
      that has since been removed. Showing the last stored diff; syncing, per-commit views and AI
      review need the checkout back. If the branch is still in another checkout,{' '}
      <code>claude-reviewer update {prUuid} --repo &lt;path&gt;</code> moves the PR there; otherwise
      use <strong>Delete</strong> to clear it out.
    </Notice>
  );
}
