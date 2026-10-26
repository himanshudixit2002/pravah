/**
 * Query keys in one place: invalidation after a mutation or a realtime event names the same key
 * the screen read with. Keys start with the module that owns the data and include the user (and
 * organization) so one person's cache never answers for another.
 */
export const queryKeys = {
  organizations: {
    all: ['organizations'] as const,
    mine: (userId: string) => ['organizations', 'mine', userId] as const,
    membership: (userId: string, organizationId: string) =>
      ['organizations', 'membership', userId, organizationId] as const,
  },
  notifications: {
    all: ['notifications'] as const,
  },
} as const;
