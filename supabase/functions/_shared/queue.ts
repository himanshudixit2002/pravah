import { z } from 'zod';
import { type SqlClient } from './sql';
import { type EventQueue, type QueueMessage } from './worker-core';

/** The queue `app.append_event` sends to (foundation migration). */
export const DOMAIN_EVENTS_QUEUE = 'domain_events';

/** Prefix of `outbox_events.last_error` for events the worker stopped retrying. */
export const PARKED_PREFIX = 'parked: ';

const MessageRowSchema = z.object({
  msg_id: z.union([z.string(), z.number(), z.bigint()]).transform(String),
  read_ct: z.coerce.number().int().nonnegative(),
  enqueued_at: z.coerce.date(),
  message: z.unknown(),
});

export const READ_SQL =
  'select msg_id, read_ct, enqueued_at, message from pgmq.read($1::text, $2::integer, $3::integer)';

/**
 * Each write is one statement, so the queue and the outbox row change together. The `update` sits
 * in a data-modifying CTE, which Postgres runs exactly once whether or not a row matches (a message
 * whose envelope had no usable id still gets archived).
 */
export const ACKNOWLEDGE_SQL = `with marked as (
  update public.outbox_events
     set dispatched_at = now(), last_error = null, attempts = greatest(attempts, $4::integer)
   where id = $3::uuid
  returning id
)
select pgmq.archive($1::text, $2::bigint) as archived, (select count(*) from marked) as marked`;

export const RETRY_SQL = `with marked as (
  update public.outbox_events
     set last_error = $4::text, attempts = greatest(attempts, $5::integer)
   where id = $3::uuid
  returning id
)
select (select count(*) from pgmq.set_vt($1::text, $2::bigint, $6::integer)) as delayed,
       (select count(*) from marked) as marked`;

export const PARK_SQL = `with marked as (
  update public.outbox_events
     set last_error = $4::text, attempts = greatest(attempts, $5::integer)
   where id = $3::uuid
  returning id
)
select pgmq.archive($1::text, $2::bigint) as archived, (select count(*) from marked) as marked`;

export const RELEASE_SQL =
  'select count(*) as released from pgmq.set_vt($1::text, $2::bigint, 0::integer)';

/** `EventQueue` over pgmq, with the outcome mirrored on `public.outbox_events` (ADR-0004). */
export class PgmqEventQueue implements EventQueue {
  constructor(
    private readonly sql: SqlClient,
    private readonly queueName: string = DOMAIN_EVENTS_QUEUE,
  ) {}

  async read(batchSize: number, visibilityTimeoutSeconds: number): Promise<QueueMessage[]> {
    const rows = await this.sql.query(READ_SQL, [
      this.queueName,
      visibilityTimeoutSeconds,
      batchSize,
    ]);
    return rows.map((row) => {
      const parsed = MessageRowSchema.parse(row);
      return {
        messageId: parsed.msg_id,
        readCount: parsed.read_ct,
        enqueuedAt: parsed.enqueued_at,
        body: parsed.message,
      };
    });
  }

  async acknowledge(message: QueueMessage, eventId: string | null): Promise<void> {
    await this.sql.query(ACKNOWLEDGE_SQL, [
      this.queueName,
      message.messageId,
      eventId,
      message.readCount,
    ]);
  }

  async retryLater(
    message: QueueMessage,
    eventId: string | null,
    delaySeconds: number,
    reason: string,
  ): Promise<void> {
    await this.sql.query(RETRY_SQL, [
      this.queueName,
      message.messageId,
      eventId,
      reason,
      message.readCount,
      Math.round(delaySeconds),
    ]);
  }

  async park(message: QueueMessage, eventId: string | null, reason: string): Promise<void> {
    await this.sql.query(PARK_SQL, [
      this.queueName,
      message.messageId,
      eventId,
      `${PARKED_PREFIX}${reason}`,
      message.readCount,
    ]);
  }

  async release(message: QueueMessage): Promise<void> {
    await this.sql.query(RELEASE_SQL, [this.queueName, message.messageId]);
  }
}
