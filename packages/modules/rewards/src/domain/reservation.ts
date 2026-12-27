import { type CustomerId, type Money, type OrganizationId, type UserId } from '@pravah/kernel';
import {
  type AccountingTreatment,
  type CampaignId,
  type CouponId,
  type ReservationId,
  type ReservationStatus,
  type VoucherId,
} from './types';

/**
 * A checkout hold: applying a voucher or coupon to a checkout reserves it for the invoice being built,
 * so two counters can never spend the same voucher (or the last use of a coupon). `InvoiceIssued`
 * consumes the invoice's holds (`FinalizeRedemptionsForInvoice`); a failed checkout releases them and an
 * abandoned one lets them expire.
 */
export interface ReservationProps {
  readonly id: ReservationId;
  readonly organizationId: OrganizationId;
  readonly kind: 'voucher' | 'coupon';
  readonly voucherId: VoucherId | null;
  readonly couponId: CouponId | null;
  /** The code as stored (normalised). */
  readonly code: string;
  readonly campaignId: CampaignId;
  readonly customerId: CustomerId | null;
  /** The invoice the checkout is building (sales generates the id before issuing it). */
  readonly invoiceId: string;
  /** Sales' key for this code in this checkout: a retried reservation returns the first one. */
  readonly idempotencyKey: string;
  readonly branchId: string | null;
  readonly discount: Money | null;
  readonly treatment: AccountingTreatment;
  readonly status: ReservationStatus;
  readonly expiresAt: Date;
  readonly createdAt: Date;
  readonly consumedAt: Date | null;
  readonly releasedAt: Date | null;
  readonly createdBy: UserId | null;
}

/** Long enough for a busy counter, short enough that an abandoned cart frees the code the same shift. */
export const DEFAULT_HOLD_MINUTES = 30;

export function isLiveHold(reservation: ReservationProps, now: Date): boolean {
  return reservation.status === 'held' && reservation.expiresAt.getTime() > now.getTime();
}
