import { CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { type Channel } from './channels';
import { type DeliveryId, type NotificationId } from './ids';

export const DELIVERY_STATUSES = [
  'queued',
  'sent',
  'delivered',
  'failed',
  'invalid_token',
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export function isDeliveryStatus(value: unknown): value is DeliveryStatus {
  return typeof value === 'string' && (DELIVERY_STATUSES as readonly string[]).includes(value);
}

/**
 * What can happen to a delivery. `send_failed` is transient (retry while attempts remain),
 * `send_rejected` is permanent, `token_invalid` is the provider telling us to drop the device.
 */
export type DeliveryEvent =
  | 'send_ok'
  | 'send_failed'
  | 'send_rejected'
  | 'token_invalid'
  | 'receipt_ok'
  | 'receipt_failed'
  | 'retry';

const TRANSITIONS: Readonly<
  Record<DeliveryStatus, Readonly<Partial<Record<DeliveryEvent, DeliveryStatus>>>>
> = {
  queued: {
    send_ok: 'sent',
    send_failed: 'queued',
    send_rejected: 'failed',
    token_invalid: 'invalid_token',
  },
  sent: { receipt_ok: 'delivered', receipt_failed: 'failed', token_invalid: 'invalid_token' },
  failed: { retry: 'queued' },
  delivered: {},
  invalid_token: {},
};

export function canTransition(from: DeliveryStatus, event: DeliveryEvent): boolean {
  return TRANSITIONS[from][event] !== undefined;
}

export function transition(from: DeliveryStatus, event: DeliveryEvent): Result<DeliveryStatus> {
  const next = TRANSITIONS[from][event];
  return next === undefined
    ? err(CommonErrors.InvalidStateTransition({ from, event, entity: 'delivery' }))
    : ok(next);
}

/** One attempt to reach one recipient (a device token, an email address) over one channel. */
export interface Delivery {
  readonly id: DeliveryId;
  readonly notificationId: NotificationId;
  readonly channel: Channel;
  /** Adapter name: `expo`, `inbox`, `mock-email`... */
  readonly provider: string;
  /** Push token, email address or phone the delivery targets; null for the inbox. */
  readonly recipient: string | null;
  readonly providerMessageId: string | null;
  readonly status: DeliveryStatus;
  readonly error: string | null;
  readonly attempts: number;
  readonly sentAt: Date | null;
  readonly receiptCheckedAt: Date | null;
  readonly createdAt: Date;
}

/** A transient send failure is retried this many times before the delivery is marked failed. */
export const MAX_SEND_ATTEMPTS = 3;

export function recordSent(
  delivery: Delivery,
  providerMessageId: string,
  at: Date,
): Result<Delivery> {
  const next = transition(delivery.status, 'send_ok');
  if (!next.ok) return next;
  return ok({
    ...delivery,
    status: next.value,
    providerMessageId,
    error: null,
    attempts: delivery.attempts + 1,
    sentAt: at,
  });
}

/** Transport-level failure: stays queued while attempts remain, otherwise fails for good. */
export function recordSendFailure(delivery: Delivery, error: string): Result<Delivery> {
  const attempts = delivery.attempts + 1;
  const event: DeliveryEvent = attempts >= MAX_SEND_ATTEMPTS ? 'send_rejected' : 'send_failed';
  const next = transition(delivery.status, event);
  if (!next.ok) return next;
  return ok({ ...delivery, status: next.value, error, attempts });
}

/** The provider refused the message (too big, bad credentials): no point retrying. */
export function recordRejected(delivery: Delivery, error: string): Result<Delivery> {
  const next = transition(delivery.status, 'send_rejected');
  if (!next.ok) return next;
  return ok({ ...delivery, status: next.value, error, attempts: delivery.attempts + 1 });
}

export function recordInvalidToken(delivery: Delivery, error: string, at: Date): Result<Delivery> {
  const next = transition(delivery.status, 'token_invalid');
  if (!next.ok) return next;
  const wasQueued = delivery.status === 'queued';
  return ok({
    ...delivery,
    status: next.value,
    error,
    attempts: wasQueued ? delivery.attempts + 1 : delivery.attempts,
    receiptCheckedAt: wasQueued ? delivery.receiptCheckedAt : at,
  });
}

export type ReceiptOutcome =
  | { readonly kind: 'ok' }
  | { readonly kind: 'error'; readonly error: string }
  | { readonly kind: 'invalid_token'; readonly error: string };

export function recordReceipt(
  delivery: Delivery,
  outcome: ReceiptOutcome,
  at: Date,
): Result<Delivery> {
  if (outcome.kind === 'invalid_token') return recordInvalidToken(delivery, outcome.error, at);
  const next = transition(delivery.status, outcome.kind === 'ok' ? 'receipt_ok' : 'receipt_failed');
  if (!next.ok) return next;
  return ok({
    ...delivery,
    status: next.value,
    error: outcome.kind === 'ok' ? null : outcome.error,
    receiptCheckedAt: at,
  });
}

export function retryDelivery(delivery: Delivery): Result<Delivery> {
  const next = transition(delivery.status, 'retry');
  if (!next.ok) return next;
  return ok({ ...delivery, status: next.value, error: null, attempts: 0 });
}

/** Expo drops receipts after a day; stop polling but keep `sent` because nothing says it failed. */
export function recordReceiptUnavailable(delivery: Delivery, at: Date): Delivery {
  return { ...delivery, receiptCheckedAt: at };
}
