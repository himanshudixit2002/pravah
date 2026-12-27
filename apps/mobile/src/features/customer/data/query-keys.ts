import { type ReviewSort, type ReviewSubjectType } from './reviews';

/**
 * Query keys of the customer screens, following the shell's rule (`src/lib/query-keys.ts`): the
 * owning module first, then the viewer (user id, or `anonymous` for public reads), so one person's
 * cache never answers for another. Notification keys start with `notifications`, which the shell
 * invalidates whenever a push arrives.
 */
export const ANONYMOUS = 'anonymous';

export const customerKeys = {
  marketplace: {
    all: ['marketplace'] as const,
    home: (viewer: string, area: string) => ['marketplace', 'home', viewer, area] as const,
    search: (viewer: string, request: string) => ['marketplace', 'search', viewer, request] as const,
    suggest: (prefix: string) => ['marketplace', 'suggest', prefix] as const,
    recentSearches: (userId: string) => ['marketplace', 'recent-searches', userId] as const,
    storefront: (viewer: string, slug: string) =>
      ['marketplace', 'storefront', viewer, slug] as const,
    product: (viewer: string, slug: string, productSlug: string) =>
      ['marketplace', 'product', viewer, slug, productSlug] as const,
    campaign: (viewer: string, slug: string, campaignId: string) =>
      ['marketplace', 'campaign', viewer, slug, campaignId] as const,
    following: (userId: string) => ['marketplace', 'following', userId] as const,
    feed: (userId: string) => ['marketplace', 'feed', userId] as const,
    announcement: (userId: string, announcementId: string) =>
      ['marketplace', 'announcement', userId, announcementId] as const,
  },
  rewards: {
    all: ['rewards'] as const,
    wallet: (userId: string) => ['rewards', 'wallet', userId] as const,
    voucher: (userId: string, voucherId: string) =>
      ['rewards', 'voucher', userId, voucherId] as const,
    voucherQr: (userId: string, voucherId: string) =>
      ['rewards', 'voucher-qr', userId, voucherId] as const,
    claims: (userId: string) => ['rewards', 'claims', userId] as const,
    claim: (userId: string, claimId: string) => ['rewards', 'claim', userId, claimId] as const,
  },
  sales: {
    invoices: (userId: string) => ['sales', 'my-invoices', userId] as const,
    invoice: (userId: string, invoiceId: string) =>
      ['sales', 'invoice', userId, invoiceId] as const,
  },
  orders: {
    all: ['orders'] as const,
    mine: (userId: string) => ['orders', 'mine', userId] as const,
    track: (userId: string, orderId: string) => ['orders', 'track', userId, orderId] as const,
    slots: (organizationId: string) => ['orders', 'slots', organizationId] as const,
    quote: (userId: string, cart: string) => ['orders', 'quote', userId, cart] as const,
  },
  engagement: {
    all: ['engagement'] as const,
    upcoming: (viewer: string) => ['engagement', 'upcoming', viewer] as const,
    entries: (userId: string) => ['engagement', 'entries', userId] as const,
    draw: (viewer: string, drawId: string) => ['engagement', 'draw', viewer, drawId] as const,
    verification: (drawId: string) => ['engagement', 'verification', drawId] as const,
    winnings: (userId: string) => ['engagement', 'winnings', userId] as const,
    winning: (userId: string, winnerId: string) =>
      ['engagement', 'winning', userId, winnerId] as const,
    play: (userId: string, playId: string) => ['engagement', 'play', userId, playId] as const,
    loyalty: (userId: string) => ['engagement', 'loyalty', userId] as const,
    loyaltyDetail: (userId: string, organizationId: string) =>
      ['engagement', 'loyalty', userId, organizationId] as const,
  },
  reviews: {
    all: ['reviews'] as const,
    subject: (viewer: string, type: ReviewSubjectType, id: string, sort: ReviewSort) =>
      ['reviews', 'subject', viewer, type, id, sort] as const,
    aggregate: (type: ReviewSubjectType, id: string) => ['reviews', 'aggregate', type, id] as const,
    mine: (userId: string) => ['reviews', 'mine', userId] as const,
  },
  customers: {
    linked: (userId: string) => ['customers', 'linked', userId] as const,
  },
  identity: {
    profile: (userId: string) => ['identity', 'profile', userId] as const,
    sessions: (userId: string) => ['identity', 'sessions', userId] as const,
    exports: (userId: string) => ['identity', 'exports', userId] as const,
  },
  notifications: {
    inbox: (userId: string, filter: 'all' | 'unread') =>
      ['notifications', 'inbox', userId, filter] as const,
    unread: (userId: string) => ['notifications', 'unread', userId] as const,
    preferences: (userId: string) => ['notifications', 'preferences', userId] as const,
  },
} as const;
