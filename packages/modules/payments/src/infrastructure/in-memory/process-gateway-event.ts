import { asId, type OrganizationId } from '@pravah/kernel';
import { applyPaymentEvent, lookupKeys } from '../../domain/apply-gateway-event';
import { type GatewayProvider } from '../../domain/constants';
import {
  isDunningStatus,
  isPaymentScoped,
  type GatewayEvent,
  type PaymentLinkClosedEvent,
  type PaymentLinkPaidEvent,
  type PaymentScopedEvent,
  type SubscriptionChargedEvent,
  type SubscriptionUpdatedEvent,
  type TransferEvent,
} from '../../domain/gateway-event';
import { type PaymentId } from '../../domain/ids';
import { PRAVAH_NOTES, readNote } from '../../domain/notes';
import { Payment } from '../../domain/payment';
import { type PendingEvent } from '../../domain/pending-event';
import { toUnix } from '../razorpay/entities';
import { type InMemoryPaymentsStore } from './store';

export interface ProcessedOutcome {
  readonly status: 'processed' | 'ignored';
  readonly paymentId: PaymentId | null;
  readonly organizationId: OrganizationId | null;
  readonly events: readonly PendingEvent[];
  /** Writes every change of the event at once (the in-memory transaction). */
  readonly commit: () => void;
}

export interface ParkedOutcome {
  readonly status: 'parked';
  readonly errorCode: string;
  readonly paymentId: PaymentId | null;
  readonly organizationId: OrganizationId | null;
}

export type ProcessOutcome = ProcessedOutcome | ParkedOutcome;

function parked(errorCode: string, payment?: Payment): ParkedOutcome {
  return {
    status: 'parked',
    errorCode,
    paymentId: payment?.id ?? null,
    organizationId: payment?.props.organizationId ?? null,
  };
}

function done(
  payment: Payment | null,
  events: readonly PendingEvent[],
  commit: () => void,
  status: 'processed' | 'ignored' = 'processed',
): ProcessedOutcome {
  return {
    status,
    paymentId: payment?.id ?? null,
    organizationId: payment?.props.organizationId ?? null,
    events,
    commit,
  };
}

const ignored = (): ProcessedOutcome => done(null, [], () => undefined, 'ignored');

function markLinkPaid(store: InMemoryPaymentsStore, paymentId: PaymentId, at: Date): void {
  const link = store.linkOfPayment(paymentId);
  if (link?.status === 'created') store.links.set(link.id, { ...link, status: 'paid', paidAt: at });
}

function paymentEvent(
  store: InMemoryPaymentsStore,
  provider: GatewayProvider,
  event: PaymentScopedEvent,
): ProcessOutcome {
  const keys = lookupKeys(event);
  const byNotes =
    keys.paymentId === null ? undefined : store.payments.get(asId<'PaymentId'>(keys.paymentId));
  const payment =
    store.findByGatewayPayment(provider, keys.gatewayPaymentId) ??
    store.findByOrder(provider, keys.gatewayOrderId) ??
    (byNotes?.props.provider === provider ? byNotes : undefined);
  if (!payment) return parked('PAYMENTS_PAYMENT_NOT_FOUND');
  const result = applyPaymentEvent(payment, event, () => store.ids.next<'RefundId'>());
  if (!result.ok) return parked(result.error.code, payment);
  const step = result.value;
  return done(payment, step.events, () => {
    if (!step.changed) return;
    store.payments.set(payment.id, step.payment);
    if (event.kind === 'payment.captured') markLinkPaid(store, payment.id, event.at);
  });
}

function linkPaid(
  store: InMemoryPaymentsStore,
  provider: GatewayProvider,
  event: PaymentLinkPaidEvent,
): ProcessOutcome {
  const link = [...store.links.values()].find(
    (l) => l.provider === provider && l.gatewayLinkId === event.gatewayLinkId,
  );
  const payment = link === undefined ? undefined : store.payments.get(link.paymentId);
  if (!link || !payment) return parked('PAYMENTS_LINK_NOT_FOUND');
  const result = payment.capture({ ...event });
  if (!result.ok) return parked(result.error.code, payment);
  const step = result.value;
  return done(payment, step.events, () => {
    if (step.changed) store.payments.set(payment.id, step.payment);
    markLinkPaid(store, payment.id, event.at);
  });
}

function linkClosed(
  store: InMemoryPaymentsStore,
  provider: GatewayProvider,
  event: PaymentLinkClosedEvent,
): ProcessOutcome {
  const link = [...store.links.values()].find(
    (l) => l.provider === provider && l.gatewayLinkId === event.gatewayLinkId,
  );
  if (!link) return ignored();
  const payment = store.payments.get(link.paymentId) ?? null;
  return done(payment, [], () => {
    if (link.status !== 'created') return;
    const status = event.kind === 'payment_link.cancelled' ? 'cancelled' : 'expired';
    store.links.set(link.id, {
      ...link,
      status,
      cancelledAt: status === 'cancelled' ? event.at : null,
    });
    if (payment) store.payments.set(payment.id, payment.cancel(event.at).payment);
  });
}

function subscriptionOf(
  store: InMemoryPaymentsStore,
  provider: GatewayProvider,
  gatewayId: string,
) {
  return [...store.subscriptions.values()].find(
    (s) => s.provider === provider && s.gatewaySubscriptionId === gatewayId,
  );
}

function subscriptionCharged(
  store: InMemoryPaymentsStore,
  provider: GatewayProvider,
  event: SubscriptionChargedEvent,
): ProcessOutcome {
  const subscription = subscriptionOf(store, provider, event.gatewaySubscriptionId);
  if (!subscription) return parked('PAYMENTS_AUTOPAY_NOT_FOUND');
  const existing = store.findByGatewayPayment(provider, event.gatewayPaymentId);
  if (existing) return done(existing, [], () => undefined);
  const draft = Payment.create({
    id: store.ids.next<'PaymentId'>(),
    intent: {
      organizationId: subscription.organizationId,
      flow: 'platform_billing',
      referenceType: 'subscription',
      referenceId: subscription.billingSubscriptionId,
      amount: event.amount,
      customerId: null,
      description: 'Plan subscription charge',
      metadata: {},
      idempotencyKey: `subscription-charge:${event.gatewayPaymentId}`,
    },
    provider,
    collectionMode: null,
    gatewayOrderId: null,
    at: event.at,
  });
  const result = draft.capture({ ...event });
  if (!result.ok) return parked(result.error.code);
  const step = result.value;
  return done(step.payment, step.events, () => {
    store.payments.set(step.payment.id, step.payment);
    store.subscriptions.set(subscription.id, {
      ...subscription,
      status: 'active',
      updatedAt: event.at,
    });
  });
}

function subscriptionUpdated(
  store: InMemoryPaymentsStore,
  provider: GatewayProvider,
  event: SubscriptionUpdatedEvent,
): ProcessOutcome {
  const subscription = subscriptionOf(store, provider, event.gatewaySubscriptionId);
  if (!subscription) return ignored();
  const next = {
    ...subscription,
    status: event.status,
    cancelledAt:
      event.status === 'cancelled'
        ? (subscription.cancelledAt ?? event.at)
        : subscription.cancelledAt,
    updatedAt: event.at,
  };
  if (!isDunningStatus(event.status)) {
    return done(null, [], () => store.subscriptions.set(subscription.id, next));
  }
  // A failed autopay charge is a dunning signal: one failed platform payment per status change.
  const key = `subscription-dunning:${subscription.gatewaySubscriptionId}:${event.status}:${toUnix(event.at)}`;
  const existing = store.findByKey(subscription.organizationId, key);
  if (existing) return done(existing, [], () => store.subscriptions.set(subscription.id, next));
  const draft = Payment.create({
    id: store.ids.next<'PaymentId'>(),
    intent: {
      organizationId: subscription.organizationId,
      flow: 'platform_billing',
      referenceType: 'subscription',
      referenceId: subscription.billingSubscriptionId,
      amount: subscription.amount,
      customerId: null,
      description: 'Plan subscription charge',
      metadata: {},
      idempotencyKey: key,
    },
    provider,
    collectionMode: null,
    gatewayOrderId: null,
    at: event.at,
  });
  const failed = draft.fail({
    gatewayPaymentId: null,
    reason: `autopay ${event.status}`,
    at: event.at,
  });
  if (!failed.ok) return parked(failed.error.code);
  const step = failed.value;
  return done(step.payment, step.events, () => {
    store.payments.set(step.payment.id, step.payment);
    store.subscriptions.set(subscription.id, next);
  });
}

function transferEvent(
  store: InMemoryPaymentsStore,
  provider: GatewayProvider,
  event: TransferEvent,
): ProcessOutcome {
  const ours = readNote(event.notes, PRAVAH_NOTES.transferId);
  const transfer =
    [...store.transfers.values()].find(
      (t) => t.provider === provider && t.gatewayTransferId === event.gatewayTransferId,
    ) ?? (ours === null ? undefined : store.transfers.get(asId<'TransferId'>(ours)));
  if (!transfer) return ignored();
  const payment = store.payments.get(transfer.paymentId) ?? null;
  const status =
    event.kind === 'transfer.processed'
      ? 'processed'
      : event.kind === 'transfer.failed'
        ? 'failed'
        : 'reversed';
  return done(payment, [], () => {
    store.transfers.set(transfer.id, {
      ...transfer,
      status,
      gatewayTransferId: event.gatewayTransferId,
      processedAt: status === 'processed' ? event.at : transfer.processedAt,
      failureReason: status === 'failed' ? (event.reason ?? 'transfer failed') : null,
    });
  });
}

/**
 * The in-memory twin of `payments_apply_webhook`'s dispatch: finds the record an event belongs to
 * and computes the change. Nothing is written unless the caller commits.
 */
export function processGatewayEvent(
  store: InMemoryPaymentsStore,
  provider: GatewayProvider,
  event: GatewayEvent,
): ProcessOutcome {
  if (isPaymentScoped(event)) return paymentEvent(store, provider, event);
  switch (event.kind) {
    case 'payment_link.paid':
      return linkPaid(store, provider, event);
    case 'payment_link.cancelled':
    case 'payment_link.expired':
      return linkClosed(store, provider, event);
    case 'subscription.charged':
      return subscriptionCharged(store, provider, event);
    case 'subscription.updated':
      return subscriptionUpdated(store, provider, event);
    case 'transfer.processed':
    case 'transfer.failed':
    case 'transfer.reversed':
      return transferEvent(store, provider, event);
    case 'ignored':
      return ignored();
  }
}
