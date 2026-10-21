/**
 * Deep links are app route paths. The mobile app resolves them through Expo Router's linking config
 * and the web app prefixes its origin, so one string works for push taps, inbox rows and emails.
 */
export const deepLinks = {
  inbox: () => '/notifications',
  order: (orderId: string) => `/orders/${orderId}`,
  claim: (claimId: string) => `/claims/${claimId}`,
  voucher: (voucherId: string) => `/wallet/vouchers/${voucherId}`,
  draw: (drawId: string) => `/draws/${drawId}`,
  winner: (drawId: string, winnerId: string) => `/draws/${drawId}/winners/${winnerId}`,
  purchase: (invoiceId: string) => `/purchases/${invoiceId}`,
  security: () => '/settings/security',
  invite: (token: string) => `/invite/${token}`,
  announcement: (organizationId: string, announcementId: string) =>
    `/businesses/${organizationId}/announcements/${announcementId}`,
  businessClaim: (organizationId: string, claimId: string) =>
    `/business/${organizationId}/claims/${claimId}`,
  businessProduct: (organizationId: string, productId: string) =>
    `/business/${organizationId}/inventory/products/${productId}`,
  businessInvoice: (organizationId: string, invoiceId: string) =>
    `/business/${organizationId}/invoices/${invoiceId}`,
  businessBilling: (organizationId: string) => `/business/${organizationId}/settings/billing`,
  businessTeam: (organizationId: string) => `/business/${organizationId}/settings/team`,
} as const;
