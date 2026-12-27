import { ok, pageFromRows, type AsyncResult, type Page } from '@pravah/kernel';
import { z } from 'zod';
import { type WebhookEventId } from '../../domain/ids';
import { type PaymentEventStore, type WebhookEventListQuery } from '../../domain/ports';
import {
  type WebhookEnvelope,
  type WebhookEventRecord,
  type WebhookOutcome,
} from '../../domain/webhook-event';
import { decodeKeyset, encodeKeyset } from '../keyset';
import { callRpc, PAYMENT_TABLES, selectOne, type PaymentsDb } from './client';
import { gatewayEventJson } from './event-json';
import { EventRowSchema, OutcomeSchema, toEventRecord } from './rows-records';

const EventListSchema = z.array(EventRowSchema);

/**
 * `payment_events` over Postgres: `apply` is one call to `payments_apply_webhook` (service role),
 * which stores the body and applies the normalized event in the same transaction.
 */
export class SupabasePaymentEventStore implements PaymentEventStore {
  constructor(private readonly db: PaymentsDb) {}

  apply(envelope: WebhookEnvelope): AsyncResult<WebhookOutcome> {
    return callRpc(
      this.db,
      'payments_apply_webhook',
      {
        p_provider: envelope.provider,
        p_provider_event_id: envelope.providerEventId,
        p_type: envelope.eventType,
        p_payload: envelope.payload,
        p_event: envelope.event === null ? null : gatewayEventJson(envelope.event),
        p_signature_valid: envelope.signatureValid,
        p_received_at: envelope.receivedAt.toISOString(),
        p_correlation_id: envelope.correlationId,
      },
      OutcomeSchema,
    );
  }

  async findById(id: WebhookEventId): AsyncResult<WebhookEventRecord | null> {
    const row = await selectOne(
      this.db.from(PAYMENT_TABLES.events).select('*').eq('id', id).maybeSingle(),
      EventRowSchema,
      PAYMENT_TABLES.events,
    );
    return row.ok ? ok(row.value === null ? null : toEventRecord(row.value)) : row;
  }

  async list(query: WebhookEventListQuery): AsyncResult<Page<WebhookEventRecord>> {
    const cursor = decodeKeyset(query.page.cursor);
    const rows = await callRpc(
      this.db,
      'payments_list_events',
      {
        p_provider: query.provider ?? null,
        p_status: query.status ?? null,
        p_event_type: query.eventType ?? null,
        p_before_at: cursor?.at ?? null,
        p_before_id: cursor?.id ?? null,
        p_limit: query.page.limit + 1,
      },
      EventListSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value.map(toEventRecord), query.page.limit, (e) =>
        encodeKeyset(e.receivedAt, e.id),
      ),
    );
  }

  async listParked(limit: number, maxAttempts: number): AsyncResult<readonly WebhookEventRecord[]> {
    const rows = await callRpc(
      this.db,
      'payments_parked_events',
      { p_limit: limit, p_max_attempts: maxAttempts },
      EventListSchema,
    );
    return rows.ok ? ok(rows.value.map(toEventRecord)) : rows;
  }
}
