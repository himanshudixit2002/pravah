import { ok, type AsyncResult, type Page } from '@pravah/kernel';
import { PaymentErrors } from '../../domain/errors';
import { type WebhookEventId } from '../../domain/ids';
import { type PaymentEventStore, type WebhookEventListQuery } from '../../domain/ports';
import {
  type WebhookEnvelope,
  type WebhookEventRecord,
  type WebhookOutcome,
} from '../../domain/webhook-event';
import { pageNewestFirst } from '../keyset';
import { processGatewayEvent, type ProcessOutcome } from './process-gateway-event';
import { type InMemoryPaymentsStore } from './store';

/** In-memory `payment_events` with the semantics of `payments_apply_webhook`. */
export class InMemoryPaymentEventStore implements PaymentEventStore {
  constructor(private readonly store: InMemoryPaymentsStore) {}

  async apply(envelope: WebhookEnvelope): AsyncResult<WebhookOutcome> {
    const { store } = this;
    if (!envelope.signatureValid) {
      const record: WebhookEventRecord = {
        id: store.ids.next<'WebhookEventId'>(),
        provider: envelope.provider,
        providerEventId: envelope.providerEventId,
        eventType: envelope.eventType,
        payload: envelope.payload,
        signatureValid: false,
        status: 'rejected',
        attempts: 0,
        organizationId: null,
        paymentId: null,
        receivedAt: envelope.receivedAt,
        processedAt: null,
        processingError: PaymentErrors.WebhookSignatureInvalid.code,
      };
      store.events.set(record.id, record);
      return ok({
        status: 'rejected',
        eventId: record.id,
        paymentId: null,
        errorCode: record.processingError,
      });
    }
    const existing = [...store.events.values()].find(
      (e) =>
        e.signatureValid &&
        e.provider === envelope.provider &&
        e.providerEventId === envelope.providerEventId,
    );
    if (existing && (existing.status === 'processed' || existing.status === 'ignored')) {
      return ok({
        status: 'duplicate',
        eventId: existing.id,
        paymentId: existing.paymentId,
        errorCode: null,
      });
    }
    const outcome: ProcessOutcome =
      envelope.event === null
        ? {
            status: 'parked',
            errorCode: PaymentErrors.WebhookPayloadInvalid.code,
            paymentId: null,
            organizationId: null,
          }
        : processGatewayEvent(store, envelope.provider, envelope.event);
    if (outcome.status !== 'parked') outcome.commit();
    const record: WebhookEventRecord = {
      id: existing?.id ?? store.ids.next<'WebhookEventId'>(),
      provider: envelope.provider,
      providerEventId: envelope.providerEventId,
      eventType: envelope.eventType,
      payload: envelope.payload,
      signatureValid: true,
      status: outcome.status,
      attempts: (existing?.attempts ?? 0) + 1,
      organizationId: outcome.organizationId ?? existing?.organizationId ?? null,
      paymentId: outcome.paymentId ?? existing?.paymentId ?? null,
      receivedAt: existing?.receivedAt ?? envelope.receivedAt,
      processedAt: outcome.status === 'parked' ? null : store.clock.now(),
      processingError: outcome.status === 'parked' ? outcome.errorCode : null,
    };
    store.events.set(record.id, record);
    if (outcome.status !== 'parked') {
      await store.publish(outcome.events, {
        organizationId: outcome.organizationId,
        actorId: null,
        correlationId: envelope.correlationId,
      });
    }
    return ok({
      status: outcome.status,
      eventId: record.id,
      paymentId: record.paymentId,
      errorCode: outcome.status === 'parked' ? outcome.errorCode : null,
    });
  }

  findById(id: WebhookEventId): AsyncResult<WebhookEventRecord | null> {
    return Promise.resolve(ok(this.store.events.get(id) ?? null));
  }

  list(query: WebhookEventListQuery): AsyncResult<Page<WebhookEventRecord>> {
    const rows = [...this.store.events.values()].filter(
      (e) =>
        (query.provider === undefined || e.provider === query.provider) &&
        (query.status === undefined || e.status === query.status) &&
        (query.eventType === undefined || e.eventType === query.eventType),
    );
    return Promise.resolve(
      ok(pageNewestFirst(rows, query.page, (e) => ({ at: e.receivedAt, id: e.id }))),
    );
  }

  listParked(limit: number, maxAttempts: number): AsyncResult<readonly WebhookEventRecord[]> {
    const rows = [...this.store.events.values()]
      .filter((e) => e.status === 'parked' && e.attempts < maxAttempts)
      .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime() || a.id.localeCompare(b.id))
      .slice(0, limit);
    return Promise.resolve(ok(rows));
  }
}
