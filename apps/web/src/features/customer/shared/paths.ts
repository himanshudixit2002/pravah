/**
 * Every customer-account URL in one place, so links, redirects, revalidation and the deep links of
 * notifications (`components/notifications/deep-link.ts`) cannot drift apart.
 */
const ACCOUNT = '/account';

export const accountPaths = {
  overview: ACCOUNT,
  wallet: `${ACCOUNT}/wallet`,
  voucher: (voucherId: string) => `${ACCOUNT}/wallet/${encodeURIComponent(voucherId)}`,
  purchases: `${ACCOUNT}/purchases`,
  invoice: (invoiceId: string) =>
    `${ACCOUNT}/purchases/invoices/${encodeURIComponent(invoiceId)}`,
  invoicePdf: (invoiceId: string) =>
    `${ACCOUNT}/purchases/invoices/${encodeURIComponent(invoiceId)}/pdf`,
  order: (orderId: string) => `${ACCOUNT}/orders/${encodeURIComponent(orderId)}`,
  draws: `${ACCOUNT}/draws`,
  loyalty: `${ACCOUNT}/loyalty`,
  following: `${ACCOUNT}/following`,
  claims: `${ACCOUNT}/claims`,
  claim: (claimId: string) => `${ACCOUNT}/claims/${encodeURIComponent(claimId)}`,
  reviews: `${ACCOUNT}/reviews`,
  notifications: `${ACCOUNT}/notifications`,
  settings: `${ACCOUNT}/settings`,
  settingsTab: (tab: string) => `${ACCOUNT}/settings?tab=${encodeURIComponent(tab)}`,
} as const;

/** The public storefront of a business (owned by the public surface). */
export function storefrontPath(slug: string): string {
  return `/b/${encodeURIComponent(slug)}`;
}

/** The public draw page with its countdown, live reveal and proof (owned by the public surface). */
export function publicDrawPath(drawId: string): string {
  return `/draws/${encodeURIComponent(drawId)}`;
}
