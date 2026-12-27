/**
 * Query keys of business mode, in the shell's convention (`src/lib/query-keys.ts`): the module
 * that owns the data first, then the user and the organization, so one person's or one shop's
 * cache never answers for another. Invalidation after a mutation or a realtime change names the
 * same key the screen read with.
 */
type Scope = readonly [userId: string, organizationId: string];

export const businessKeys = {
  organization: (...[userId, organizationId]: Scope) =>
    ['organizations', 'detail', userId, organizationId] as const,
  branches: (...[userId, organizationId]: Scope) =>
    ['organizations', 'branches', userId, organizationId] as const,
  /** The branch chosen on this device (AsyncStorage, read through the query cache). */
  branchPreference: (...[userId, organizationId]: Scope) =>
    ['organizations', 'branch-preference', userId, organizationId] as const,
  catalog: {
    search: (userId: string, organizationId: string, query: string) =>
      ['catalog', 'search', userId, organizationId, query] as const,
  },
  inventory: {
    all: (...[userId, organizationId]: Scope) => ['inventory', userId, organizationId] as const,
    levels: (userId: string, organizationId: string, productId: string) =>
      ['inventory', userId, organizationId, 'levels', productId] as const,
    lowStock: (userId: string, organizationId: string, branchId: string | null) =>
      ['inventory', userId, organizationId, 'low-stock', branchId ?? 'all'] as const,
  },
  customers: {
    all: (...[userId, organizationId]: Scope) => ['customers', userId, organizationId] as const,
    search: (userId: string, organizationId: string, query: string) =>
      ['customers', userId, organizationId, 'search', query] as const,
    detail: (userId: string, organizationId: string, customerId: string) =>
      ['customers', userId, organizationId, 'detail', customerId] as const,
  },
  sales: {
    all: (...[userId, organizationId]: Scope) => ['sales', userId, organizationId] as const,
    invoice: (userId: string, organizationId: string, invoiceId: string) =>
      ['sales', userId, organizationId, 'invoice', invoiceId] as const,
    cashSession: (userId: string, organizationId: string, branchId: string) =>
      ['sales', userId, organizationId, 'cash-session', branchId] as const,
  },
  rewards: {
    claims: (...[userId, organizationId]: Scope) =>
      ['rewards', userId, organizationId, 'claims'] as const,
    claim: (userId: string, organizationId: string, claimId: string) =>
      ['rewards', userId, organizationId, 'claims', claimId] as const,
  },
  orders: {
    all: (...[userId, organizationId]: Scope) => ['orders', userId, organizationId] as const,
    order: (userId: string, organizationId: string, orderId: string) =>
      ['orders', userId, organizationId, 'order', orderId] as const,
  },
  reporting: {
    today: (userId: string, organizationId: string, branchId: string | null) =>
      ['reporting', userId, organizationId, 'today', branchId ?? 'all'] as const,
  },
  announcements: {
    all: (...[userId, organizationId]: Scope) =>
      ['marketplace', userId, organizationId, 'announcements'] as const,
  },
  /** Starts with the shell's `queryKeys.notifications.all`, so a pushed notification refreshes it. */
  inbox: (userId: string) => ['notifications', 'inbox', userId] as const,
} as const;
