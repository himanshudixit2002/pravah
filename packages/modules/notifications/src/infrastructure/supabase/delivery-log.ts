import { ok, type AsyncResult } from '@pravah/kernel';
import { type Delivery } from '../../domain/delivery';
import { type NotificationId } from '../../domain/ids';
import { type DeliveryLog } from '../../domain/ports';
import { TABLES, type SupabaseLike } from './client';
import { failed } from './errors';
import { DeliveryRowSchema, parseRows, toDelivery, toDeliveryRow } from './rows';

const DELIVERY_COLUMNS =
  'id, notification_id, channel, provider, recipient, provider_message_id, status, error, attempts, sent_at, receipt_checked_at, created_at';

/** Worker-side (service role): the deliveries table has no user policies. */
export class SupabaseDeliveryLog implements DeliveryLog {
  constructor(private readonly db: SupabaseLike) {}

  async findByNotification(notificationId: NotificationId): AsyncResult<readonly Delivery[]> {
    const { data, error } = await this.db
      .from(TABLES.deliveries)
      .select(DELIVERY_COLUMNS)
      .eq('notification_id', notificationId)
      .order('created_at', { ascending: true });
    if (error) return failed(error);
    const rows = parseRows(DeliveryRowSchema, data);
    return rows.ok ? ok(rows.value.map(toDelivery)) : rows;
  }

  async findQueued(notificationIds: readonly NotificationId[]): AsyncResult<readonly Delivery[]> {
    if (notificationIds.length === 0) return ok([]);
    const { data, error } = await this.db
      .from(TABLES.deliveries)
      .select(DELIVERY_COLUMNS)
      .in('notification_id', notificationIds)
      .eq('status', 'queued');
    if (error) return failed(error);
    const rows = parseRows(DeliveryRowSchema, data);
    return rows.ok ? ok(rows.value.map(toDelivery)) : rows;
  }

  async findAwaitingReceipts(
    provider: string,
    sentBefore: Date,
    limit: number,
  ): AsyncResult<readonly Delivery[]> {
    const { data, error } = await this.db
      .from(TABLES.deliveries)
      .select(DELIVERY_COLUMNS)
      .eq('provider', provider)
      .eq('status', 'sent')
      .is('receipt_checked_at', null)
      .lte('sent_at', sentBefore.toISOString())
      .order('sent_at', { ascending: true })
      .limit(limit);
    if (error) return failed(error);
    const rows = parseRows(DeliveryRowSchema, data);
    return rows.ok ? ok(rows.value.map(toDelivery)) : rows;
  }

  async saveAll(deliveries: readonly Delivery[]): AsyncResult<void> {
    if (deliveries.length === 0) return ok();
    // Rows already exist (created by enqueue); upsert on the primary key is a bulk update.
    const { error } = await this.db
      .from(TABLES.deliveries)
      .upsert(deliveries.map(toDeliveryRow), { onConflict: 'id' });
    if (error) return failed(error);
    return ok();
  }
}
