import { err, Money, ok, type DomainError, type Result } from '@pravah/kernel';
import { z } from 'zod';
import { type GatewayProvider, type GatewaySubscriptionStatus } from '../../domain/constants';
import { PaymentErrors } from '../../domain/errors';
import { type GatewayEvent } from '../../domain/gateway-event';
import { type ParsedWebhook, type WebhookHints, type WebhookParser } from '../../domain/gateway';
import {
  fromUnix,
  RazorpayPaymentLinkSchema,
  RazorpayPaymentSchema,
  RazorpayRefundSchema,
  RazorpaySubscriptionSchema,
  RazorpayTransferSchema,
  toPaymentMethod,
  type RazorpayPayment,
} from './entities';

const EnvelopeSchema = z.object({
  /** Only the mock puts the id in the body; Razorpay sends it in `x-razorpay-event-id`. */
  id: z.string().min(1).optional(),
  entity: z.literal('event'),
  account_id: z.string().optional(),
  event: z.string().min(1),
  payload: z.record(z.string(), z.object({ entity: z.unknown() })),
  created_at: z.number().int(),
});
type Envelope = z.infer<typeof EnvelopeSchema>;

const SUBSCRIPTION_STATUSES: Readonly<Record<string, GatewaySubscriptionStatus>> = {
  created: 'created',
  authenticated: 'authenticated',
  active: 'active',
  pending: 'pending',
  halted: 'halted',
  paused: 'paused',
  cancelled: 'cancelled',
  completed: 'completed',
  // An authorization link that expired before the customer authenticated it.
  expired: 'cancelled',
};

function invalid(reason: string): DomainError {
  return PaymentErrors.WebhookPayloadInvalid({ reason });
}

function entity<S extends z.ZodType>(
  envelope: Envelope,
  key: string,
  schema: S,
): Result<z.output<S>, DomainError> {
  const parsed = schema.safeParse(envelope.payload[key]?.entity);
  return parsed.success
    ? ok(parsed.data)
    : err(
        invalid(
          `${envelope.event}: ${key} ${parsed.error.issues.map((i) => i.message).join('; ')}`,
        ),
      );
}

function money(minor: number | null | undefined, currency: string): Money | null {
  return minor === null || minor === undefined ? null : Money.of(minor, currency);
}

function captureFields(payment: RazorpayPayment) {
  return {
    gatewayPaymentId: payment.id,
    amount: Money.of(payment.amount, payment.currency),
    fee: money(payment.fee, payment.currency),
    tax: money(payment.tax, payment.currency),
    method: toPaymentMethod(payment.method),
  };
}

/** Razorpay webhook JSON -> one normalized `GatewayEvent`. Unknown event types are `ignored`. */
function toEvent(envelope: Envelope): Result<GatewayEvent, DomainError> {
  const at = fromUnix(envelope.created_at);
  const type = envelope.event;
  if (type === 'payment.authorized' || type === 'payment.captured' || type === 'payment.failed') {
    const payment = entity(envelope, 'payment', RazorpayPaymentSchema);
    if (!payment.ok) return payment;
    const p = payment.value;
    const base = { at, notes: p.notes, gatewayOrderId: p.order_id ?? null };
    if (type === 'payment.authorized') {
      return ok({
        ...base,
        kind: type,
        gatewayPaymentId: p.id,
        amount: Money.of(p.amount, p.currency),
        method: toPaymentMethod(p.method),
      });
    }
    if (type === 'payment.captured') return ok({ ...base, kind: type, ...captureFields(p) });
    return ok({
      ...base,
      kind: type,
      gatewayPaymentId: p.id,
      amount: Money.of(p.amount, p.currency),
      reason: p.error_description ?? p.error_reason ?? 'payment failed',
    });
  }
  if (type === 'refund.created' || type === 'refund.processed' || type === 'refund.failed') {
    const refund = entity(envelope, 'refund', RazorpayRefundSchema);
    if (!refund.ok) return refund;
    const r = refund.value;
    return ok({
      kind: type,
      at,
      notes: r.notes,
      gatewayRefundId: r.id,
      gatewayPaymentId: r.payment_id,
      amount: Money.of(r.amount, r.currency),
      reason:
        type === 'refund.failed'
          ? 'refund failed at the payment provider'
          : (r.notes.reason ?? null),
    });
  }
  if (type === 'payment_link.paid') {
    const link = entity(envelope, 'payment_link', RazorpayPaymentLinkSchema);
    if (!link.ok) return link;
    const payment = entity(envelope, 'payment', RazorpayPaymentSchema);
    if (!payment.ok) return payment;
    return ok({
      kind: type,
      at,
      notes: { ...payment.value.notes, ...link.value.notes },
      gatewayLinkId: link.value.id,
      gatewayOrderId: payment.value.order_id ?? null,
      ...captureFields(payment.value),
    });
  }
  if (type === 'payment_link.cancelled' || type === 'payment_link.expired') {
    const link = entity(envelope, 'payment_link', RazorpayPaymentLinkSchema);
    if (!link.ok) return link;
    return ok({ kind: type, at, notes: link.value.notes, gatewayLinkId: link.value.id });
  }
  if (type.startsWith('subscription.')) {
    const subscription = entity(envelope, 'subscription', RazorpaySubscriptionSchema);
    if (!subscription.ok) return subscription;
    const s = subscription.value;
    if (type === 'subscription.charged') {
      const payment = entity(envelope, 'payment', RazorpayPaymentSchema);
      if (!payment.ok) return payment;
      return ok({
        kind: type,
        at,
        notes: s.notes,
        gatewaySubscriptionId: s.id,
        ...captureFields(payment.value),
      });
    }
    const status = SUBSCRIPTION_STATUSES[s.status];
    if (status === undefined) return err(invalid(`unknown subscription status ${s.status}`));
    return ok({
      kind: 'subscription.updated',
      at,
      notes: s.notes,
      gatewaySubscriptionId: s.id,
      status,
      reason: type,
    });
  }
  if (type === 'transfer.processed' || type === 'transfer.failed' || type === 'transfer.reversed') {
    const transfer = entity(envelope, 'transfer', RazorpayTransferSchema);
    if (!transfer.ok) return transfer;
    const t = transfer.value;
    return ok({
      kind: type,
      at: t.processed_at ? fromUnix(t.processed_at) : at,
      notes: t.notes,
      gatewayTransferId: t.id,
      gatewayPaymentId: t.source ?? null,
      amount: Money.of(t.amount, t.currency),
      reason: t.error?.description ?? t.error?.reason ?? null,
    });
  }
  return ok({ kind: 'ignored', at, notes: {}, eventType: type });
}

/** A stable id when the provider sends none: the same delivery always yields the same id. */
function fallbackEventId(envelope: Envelope): string {
  const first = Object.values(envelope.payload)[0]?.entity;
  const entityId =
    typeof first === 'object' && first !== null && 'id' in first && typeof first.id === 'string'
      ? first.id
      : 'unknown';
  return `${envelope.event}:${entityId}:${envelope.created_at}`;
}

/**
 * Parses Razorpay's webhook format. The mock gateway emits the same format, so the same parser
 * serves `provider: 'mock'` (fixtures in `webhook-parser.test.ts`).
 */
export class RazorpayWebhookParser implements WebhookParser {
  constructor(readonly provider: GatewayProvider = 'razorpay') {}

  parse(rawBody: string, hints: WebhookHints): Result<ParsedWebhook, DomainError> {
    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      return err(invalid('body is not JSON'));
    }
    return this.normalize(json, hints);
  }

  normalize(payload: unknown, hints: WebhookHints): Result<ParsedWebhook, DomainError> {
    const envelope = EnvelopeSchema.safeParse(payload);
    if (!envelope.success) return err(invalid('not a webhook event envelope'));
    const event = toEvent(envelope.data);
    if (!event.ok) return event;
    return ok({
      providerEventId: hints.eventId ?? envelope.data.id ?? fallbackEventId(envelope.data),
      eventType: envelope.data.event,
      payload,
      event: event.value,
    });
  }
}
