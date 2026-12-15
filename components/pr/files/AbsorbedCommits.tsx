import type { AbsorbedCommit } from '@/lib/git';

// For a commit in the autosquash preview: the fixup!/squash!/amend! commits
// folded into it. Renders nothing when there are none.
export default function AbsorbedCommits({
  absorbed,
  messageNeedsEdit,
}: {
  absorbed: AbsorbedCommit[];
  // Whether git would stop here to have the message edited.
  messageNeedsEdit: boolean;
}) {
  if (absorbed.length === 0) return null;
  return (
    <div className="commit-absorbed">
      Folds in:
      <ul>
        {absorbed.map((a) => (
          <li key={a.sha}>
            <code>{a.kind}</code>
            <span className="commit-sha">{a.shortSha}</span>
            <span>{a.message}</span>
          </li>
        ))}
      </ul>
      {messageNeedsEdit && (
        <p>
          A squash! is folded in, so git would stop here for the message to be edited - it&apos;s
          shown as it would be saved unchanged.
        </p>
      )}
    </div>
  );
}
