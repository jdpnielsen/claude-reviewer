// The props of the buttons under a comment and under each reply.
export const ACTION_PROPS = { size: 'compact-xs', variant: 'default', c: 'dimmed' } as const;
export const DELETE_PROPS = { ...ACTION_PROPS, c: 'var(--gh-danger-fg)' } as const;
