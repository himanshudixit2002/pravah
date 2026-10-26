import { type ProcessedEventStore } from '@pravah/events';
import { type SqlClient } from './sql';

export const WAS_PROCESSED_SQL =
  'select 1 as seen from public.processed_events where event_id = $1::uuid and handler_name = $2::text';

export const MARK_PROCESSED_SQL = 'select app.mark_event_processed($1::uuid, $2::text) as inserted';

/**
 * `processed_events (event_id, handler_name)` makes a second delivery of an event a no-op per
 * handler (ADR-0004). `app.mark_event_processed` swallows the duplicate when two workers race.
 */
export class SqlProcessedEventStore implements ProcessedEventStore {
  constructor(private readonly sql: SqlClient) {}

  async wasProcessed(eventId: string, handlerName: string): Promise<boolean> {
    const rows = await this.sql.query(WAS_PROCESSED_SQL, [eventId, handlerName]);
    return rows.length > 0;
  }

  async markProcessed(eventId: string, handlerName: string): Promise<void> {
    await this.sql.query(MARK_PROCESSED_SQL, [eventId, handlerName]);
  }
}
