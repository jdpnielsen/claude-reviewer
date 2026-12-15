// The props of the small buttons under a PR comment, its replies and a
// repo conversation, such as Edit, Resolve and Delete.
export const ACTION_PROPS = { size: 'compact-xs', variant: 'default', c: 'dimmed' } as const;
export const DELETE_PROPS = { ...ACTION_PROPS, c: 'var(--gh-danger-fg)' } as const;
