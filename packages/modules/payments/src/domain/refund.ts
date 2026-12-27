import { Money, type OrganizationId, type UserId } from '@pravah/kernel';
import { type RefundStatus } from './constants';
import { type PaymentId, type RefundId } from './ids';

/** One refund of a payment. Failed refunds stay for the audit trail but no longer count. */
export interface RefundProps {
  readonly id: RefundId;
  readonly paymentId: PaymentId;
  readonly organizationId: OrganizationId;
  readonly gatewayRefundId: string | null;
  readonly amount: Money;
  readonly status: RefundStatus;
  readonly reason: string;
  readonly idempotencyKey: string | null;
  readonly failureReason: string | null;
  readonly createdBy: UserId | null;
  readonly createdAt: Date;
  readonly processedAt: Date | null;
}

export interface RefundTotals {
  /** Money already returned to the customer. */
  readonly processed: Money;
  /** Money promised but not yet confirmed by the gateway. */
  readonly pending: Money;
  /** `processed + pending`: what a new refund must stay within. */
  readonly reserved: Money;
}

export function refundTotals(refunds: readonly RefundProps[], currency: string): RefundTotals {
  const sum = (status: RefundStatus): Money =>
    Money.sum(
      refunds.filter((r) => r.status === status).map((r) => r.amount),
      currency,
    );
  const processed = sum('processed');
  const pending = sum('pending');
  return { processed, pending, reserved: processed.add(pending) };
}

/** What can still be refunded of `amount` given the refunds so far (never negative). */
export function refundableAmount(amount: Money, refunds: readonly RefundProps[]): Money {
  const left = amount.subtract(refundTotals(refunds, amount.currency.code).reserved);
  return left.isNegative() ? Money.zero(amount.currency) : left;
}

export function findRefund(
  refunds: readonly RefundProps[],
  by: { readonly refundId?: RefundId | null; readonly gatewayRefundId?: string | null },
): RefundProps | undefined {
  if (by.refundId) {
    const match = refunds.find((r) => r.id === by.refundId);
    if (match) return match;
  }
  if (by.gatewayRefundId) return refunds.find((r) => r.gatewayRefundId === by.gatewayRefundId);
  return undefined;
}
