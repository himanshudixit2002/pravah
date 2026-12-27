import { Money } from '@pravah/kernel';
import {
  type GatewayPayment,
  type GatewayPaymentLink,
  type GatewayPaymentStatus,
  type GatewayRefund,
  type GatewaySettlement,
  type GatewaySubscriptionInfo,
  type GatewayTransfer,
} from '../../domain/gateway';
import { type GatewaySubscriptionStatus } from '../../domain/constants';
import {
  fromUnix,
  toPaymentMethod,
  type RazorpayPayment,
  type RazorpayPaymentLink,
  type RazorpayRefund,
  type RazorpaySettlement,
  type RazorpaySubscription,
  type RazorpayTransfer,
} from './entities';

/** Razorpay API entities -> the port's gateway types. */
const PAYMENT_STATUSES: Readonly<Record<string, GatewayPaymentStatus>> = {
  created: 'created',
  authorized: 'authorized',
  captured: 'captured',
  refunded: 'refunded',
  failed: 'failed',
};

export function toGatewayPayment(p: RazorpayPayment): GatewayPayment {
  const status = PAYMENT_STATUSES[p.status] ?? 'created';
  const optional = (value: number | null | undefined) =>
    value === null || value === undefined ? null : Money.of(value, p.currency);
  return {
    gatewayPaymentId: p.id,
    gatewayOrderId: p.order_id ?? null,
    amount: Money.of(p.amount, p.currency),
    status,
    method: toPaymentMethod(p.method),
    fee: optional(p.fee),
    tax: optional(p.tax),
    refunded: Money.of(p.amount_refunded ?? 0, p.currency),
    notes: p.notes,
    failureReason: p.error_description ?? null,
    createdAt: fromUnix(p.created_at),
    // The payment entity carries no capture time; reconciliation windows use the creation time.
    capturedAt: status === 'captured' || status === 'refunded' ? fromUnix(p.created_at) : null,
  };
}

export function toGatewayLink(l: RazorpayPaymentLink): GatewayPaymentLink {
  const status =
    l.status === 'paid' || l.status === 'cancelled' || l.status === 'expired'
      ? l.status
      : 'created';
  return {
    gatewayLinkId: l.id,
    shortUrl: l.short_url ?? '',
    amount: Money.of(l.amount, l.currency),
    status,
    expiresAt: l.expire_by ? fromUnix(l.expire_by) : null,
  };
}

export function toGatewayRefund(r: RazorpayRefund): GatewayRefund {
  const status = r.status === 'processed' || r.status === 'failed' ? r.status : 'pending';
  return {
    gatewayRefundId: r.id,
    gatewayPaymentId: r.payment_id,
    amount: Money.of(r.amount, r.currency),
    status,
    processedAt: status === 'processed' ? fromUnix(r.created_at) : null,
  };
}

const SUBSCRIPTION_STATUSES: Readonly<Record<string, GatewaySubscriptionStatus>> = {
  created: 'created',
  authenticated: 'authenticated',
  active: 'active',
  pending: 'pending',
  halted: 'halted',
  paused: 'paused',
  cancelled: 'cancelled',
  completed: 'completed',
  expired: 'cancelled',
};

export function toGatewaySubscription(s: RazorpaySubscription): GatewaySubscriptionInfo {
  return {
    gatewaySubscriptionId: s.id,
    gatewayPlanId: s.plan_id,
    status: SUBSCRIPTION_STATUSES[s.status] ?? 'created',
    shortUrl: s.short_url ?? null,
    currentStart: s.current_start ? fromUnix(s.current_start) : null,
    currentEnd: s.current_end ? fromUnix(s.current_end) : null,
  };
}

export function toGatewayTransfer(t: RazorpayTransfer, gatewayPaymentId: string): GatewayTransfer {
  const status =
    t.status === 'processed' || t.status === 'failed' || t.status === 'reversed'
      ? t.status
      : 'pending';
  return {
    gatewayTransferId: t.id,
    gatewayPaymentId: t.source ?? gatewayPaymentId,
    linkedAccountId: t.recipient,
    amount: Money.of(t.amount, t.currency),
    status,
    processedAt: t.processed_at ? fromUnix(t.processed_at) : null,
  };
}

export function toGatewaySettlement(s: RazorpaySettlement): GatewaySettlement {
  return {
    providerSettlementId: s.id,
    amount: Money.of(s.amount, 'INR'),
    fees: Money.of(s.fees ?? 0, 'INR'),
    tax: Money.of(s.tax ?? 0, 'INR'),
    status: s.status,
    utr: s.utr ?? null,
    settledAt: fromUnix(s.created_at),
    gatewayPaymentIds: [],
  };
}
