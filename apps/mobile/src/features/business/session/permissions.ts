import { type ResolvedMembership } from '@pravah/organizations';

/**
 * The permission keys business mode checks before offering an action (the server checks them
 * again: RLS and the SQL functions). Hiding what a role cannot do keeps a cashier's screen simple.
 */
export const BUSINESS_PERMISSIONS = {
  posUse: 'pos.use',
  invoiceView: 'invoice.view',
  invoiceCreate: 'invoice.create',
  invoiceIssue: 'invoice.issue',
  paymentRecord: 'payment.record',
  voucherRedeem: 'voucher.redeem',
  claimReview: 'claim.review',
  orderView: 'order.view',
  orderManage: 'order.manage',
  inventoryView: 'inventory.view',
  inventoryAdjust: 'inventory.adjust',
  productView: 'product.view',
  customerView: 'customer.view',
  customerManage: 'customer.manage',
  announcementPublish: 'announcement.publish',
  reportView: 'report.view',
} as const;

export type BusinessPermission = (typeof BUSINESS_PERMISSIONS)[keyof typeof BUSINESS_PERMISSIONS];

/** Owners resolve to `'*'`; everyone else carries the role's list. */
export function membershipAllows(
  membership: Pick<ResolvedMembership, 'permissions' | 'status'> | null,
  permission: BusinessPermission,
): boolean {
  if (membership?.status !== 'active') return false;
  return membership.permissions === '*' || membership.permissions.includes(permission);
}
