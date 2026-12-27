import { err, ok, type DomainError, type Money, type Result, type UserId } from '@pravah/kernel';
import { PaymentErrors } from './errors';
import { type RefundId } from './ids';
import { type Payment, type PaymentTransition } from './payment';
import { paymentRefundedEvent } from './payment-events';
import { findRefund, refundableAmount, refundTotals, type RefundProps } from './refund';

export interface RefundRequest {
  readonly refundId: RefundId;
  readonly amount: Money;
  readonly reason: string;
  readonly idempotencyKey: string | null;
  readonly createdBy: UserId | null;
  readonly at: Date;
}

/** What the gateway said about a refund: from the create-refund response or a webhook. */
export interface RefundSettlement {
  /** Our refund id when we asked for the refund; null when only the gateway id is known. */
  readonly refundId: RefundId | null;
  /** Null only when the gateway refused the request outright (no refund was created there). */
  readonly gatewayRefundId: string | null;
  readonly amount: Money;
  readonly outcome: 'pending' | 'processed' | 'failed';
  readonly failureReason: string | null;
  readonly reason: string | null;
  readonly at: Date;
  /** Id to use when the gateway reports a refund we never asked for (made on its dashboard). */
  readonly newRefundId: RefundId;
}

const GATEWAY_REFUND_REASON = 'refunded at the payment provider';

function withRefund(refunds: readonly RefundProps[], refund: RefundProps): RefundProps[] {
  const others = refunds.filter((r) => r.id !== refund.id);
  return [...others, refund];
}

/**
 * Reserves a refund: only captured payments, positive amounts in the payment's currency, and never
 * more than `amount - (processed + pending)`. A repeated idempotency key returns the first refund.
 */
export function requestRefund(
  payment: Payment,
  request: RefundRequest,
): Result<PaymentTransition, DomainError> {
  const { props } = payment;
  if (props.status !== 'captured') {
    return err(PaymentErrors.NotRefundable({ paymentId: props.id, status: props.status }));
  }
  if (!request.amount.currency.equals(props.amount.currency)) {
    return err(PaymentErrors.CurrencyMismatch({ expected: props.amount.currency.code }));
  }
  if (!request.amount.isPositive()) {
    return err(PaymentErrors.InvalidAmount({ amount: request.amount.toJSON() }));
  }
  if (request.idempotencyKey !== null) {
    const existing = props.refunds.find((r) => r.idempotencyKey === request.idempotencyKey);
    if (existing) {
      return existing.amount.equals(request.amount)
        ? ok(payment.unchanged(existing))
        : err(PaymentErrors.IdempotencyKeyReused({ refundId: existing.id }));
    }
  }
  const refundable = refundableAmount(props.amount, props.refunds);
  if (request.amount.greaterThan(refundable)) {
    return err(
      PaymentErrors.RefundExceedsAmount({
        refundable: refundable.toJSON(),
        requested: request.amount.toJSON(),
      }),
    );
  }
  const refund: RefundProps = {
    id: request.refundId,
    paymentId: props.id,
    organizationId: props.organizationId,
    gatewayRefundId: null,
    amount: request.amount,
    status: 'pending',
    reason: request.reason,
    idempotencyKey: request.idempotencyKey,
    failureReason: null,
    createdBy: request.createdBy,
    createdAt: request.at,
    processedAt: null,
  };
  return ok({
    payment: payment.with({ refunds: withRefund(props.refunds, refund) }, request.at),
    events: [],
    changed: true,
    refund,
  });
}

/** Marks a refund processed, moves the payment to `refunded` once fully refunded, emits the event. */
function processRefund(
  payment: Payment,
  refund: RefundProps,
  at: Date,
): Result<PaymentTransition, DomainError> {
  const { props } = payment;
  if (props.status !== 'captured') {
    return err(PaymentErrors.EventOutOfOrder({ paymentId: props.id, status: props.status }));
  }
  const refunds = withRefund(props.refunds, refund);
  const processed = refundTotals(refunds, props.amount.currency.code).processed;
  const full = processed.equals(props.amount);
  const step = payment.next(full ? 'refund_full' : 'refund_partial', at, { refunds });
  // isPartial: something is still left to refund after this refund (rewards claw back on full ones).
  const event = paymentRefundedEvent(step.payment.props, refund, !full);
  return ok({ ...step, events: [event], refund });
}

function settleExisting(
  payment: Payment,
  existing: RefundProps,
  s: RefundSettlement,
): Result<PaymentTransition, DomainError> {
  if (!s.amount.equals(existing.amount)) {
    return err(
      PaymentErrors.AmountMismatch({
        refundId: existing.id,
        expected: existing.amount.toJSON(),
        received: s.amount.toJSON(),
      }),
    );
  }
  const { props } = payment;
  switch (s.outcome) {
    case 'pending': {
      if (
        existing.status !== 'pending' ||
        s.gatewayRefundId === null ||
        existing.gatewayRefundId === s.gatewayRefundId
      ) {
        return ok(payment.unchanged(existing));
      }
      const refund = { ...existing, gatewayRefundId: s.gatewayRefundId };
      return ok({
        payment: payment.with({ refunds: withRefund(props.refunds, refund) }, s.at),
        events: [],
        changed: true,
        refund,
      });
    }
    case 'failed': {
      // A processed refund cannot fail later; a failed one stays failed.
      if (existing.status !== 'pending') return ok(payment.unchanged(existing));
      const refund: RefundProps = {
        ...existing,
        status: 'failed',
        gatewayRefundId: s.gatewayRefundId ?? existing.gatewayRefundId,
        failureReason: s.failureReason ?? 'refund failed',
      };
      return ok({
        payment: payment.with({ refunds: withRefund(props.refunds, refund) }, s.at),
        events: [],
        changed: true,
        refund,
      });
    }
    case 'processed': {
      if (existing.status === 'processed') return ok(payment.unchanged(existing));
      if (existing.status === 'failed') {
        // The gateway processed a refund we had written off: it must still fit.
        const refundable = refundableAmount(props.amount, props.refunds);
        if (existing.amount.greaterThan(refundable)) {
          return err(PaymentErrors.RefundExceedsAmount({ refundable: refundable.toJSON() }));
        }
      }
      return processRefund(
        payment,
        {
          ...existing,
          status: 'processed',
          gatewayRefundId: s.gatewayRefundId ?? existing.gatewayRefundId,
          failureReason: null,
          processedAt: s.at,
        },
        s.at,
      );
    }
  }
}

/** A refund first heard of through the gateway (for example one made on the provider dashboard). */
function recordGatewayRefund(
  payment: Payment,
  s: RefundSettlement,
): Result<PaymentTransition, DomainError> {
  const { props } = payment;
  if (s.gatewayRefundId === null) {
    return err(PaymentErrors.RefundNotFound({ paymentId: props.id, refundId: s.refundId }));
  }
  if (props.status === 'refunded') {
    return err(PaymentErrors.RefundExceedsAmount({ paymentId: props.id, refundable: '0' }));
  }
  if (props.status !== 'captured') {
    return err(PaymentErrors.EventOutOfOrder({ paymentId: props.id, status: props.status }));
  }
  if (!s.amount.currency.equals(props.amount.currency) || !s.amount.isPositive()) {
    return err(PaymentErrors.InvalidAmount({ amount: s.amount.toJSON() }));
  }
  const refund: RefundProps = {
    id: s.newRefundId,
    paymentId: props.id,
    organizationId: props.organizationId,
    gatewayRefundId: s.gatewayRefundId,
    amount: s.amount,
    status: s.outcome,
    reason: s.reason ?? GATEWAY_REFUND_REASON,
    idempotencyKey: null,
    failureReason: s.outcome === 'failed' ? (s.failureReason ?? 'refund failed') : null,
    createdBy: null,
    createdAt: s.at,
    processedAt: s.outcome === 'processed' ? s.at : null,
  };
  if (s.outcome !== 'failed') {
    const refundable = refundableAmount(props.amount, props.refunds);
    if (s.amount.greaterThan(refundable)) {
      return err(
        PaymentErrors.RefundExceedsAmount({
          refundable: refundable.toJSON(),
          requested: s.amount.toJSON(),
        }),
      );
    }
  }
  if (s.outcome === 'processed') return processRefund(payment, refund, s.at);
  return ok({
    payment: payment.with({ refunds: withRefund(props.refunds, refund) }, s.at),
    events: [],
    changed: true,
    refund,
  });
}

export function settleRefund(
  payment: Payment,
  settlement: RefundSettlement,
): Result<PaymentTransition, DomainError> {
  const existing = findRefund(payment.props.refunds, settlement);
  return existing
    ? settleExisting(payment, existing, settlement)
    : recordGatewayRefund(payment, settlement);
}
