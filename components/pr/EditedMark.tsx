// Marks text changed after it was posted - in the web UI, or by an agent's
// `claude-reviewer edit` - so a reviewer who already read it can tell.
// SQLite's CURRENT_TIMESTAMP is UTC without a zone.
export default function EditedMark({ at }: { at: string }) {
  return (
    <span className="edited-mark" title={`Edited ${at} UTC`}>
      (edited)
    </span>
  );
}
