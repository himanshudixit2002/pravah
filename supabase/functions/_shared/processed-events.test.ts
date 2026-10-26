import { EventDispatcher, defineHandler, parseDomainEvent } from '@pravah/events';
import { ok } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { RecordingSql, fileUploadedEnvelope, testPlatform } from './__tests__/support';
import { MARK_PROCESSED_SQL, SqlProcessedEventStore, WAS_PROCESSED_SQL } from './processed-events';

const EVENT_ID = '44444444-4444-4444-8444-444444444444';

describe('SqlProcessedEventStore', () => {
  it('asks processed_events whether the handler already ran', async () => {
    const seen = new RecordingSql(() => [{ seen: 1 }]);
    const unseen = new RecordingSql(() => []);
    expect(
      await new SqlProcessedEventStore(seen).wasProcessed(EVENT_ID, 'tax.invoice-issued'),
    ).toBe(true);
    expect(await new SqlProcessedEventStore(unseen).wasProcessed(EVENT_ID, 'x')).toBe(false);
    expect(seen.calls).toEqual([
      { text: WAS_PROCESSED_SQL, parameters: [EVENT_ID, 'tax.invoice-issued'] },
    ]);
  });

  it('records a run through app.mark_event_processed', async () => {
    const sql = new RecordingSql();
    await new SqlProcessedEventStore(sql).markProcessed(EVENT_ID, 'customers.stats.invoice_paid');
    expect(sql.calls).toEqual([
      { text: MARK_PROCESSED_SQL, parameters: [EVENT_ID, 'customers.stats.invoice_paid'] },
    ]);
  });

  it('makes the dispatcher skip a handler that already ran for the event', async () => {
    const envelope = fileUploadedEnvelope();
    const processed = new Set<string>();
    const sql = new RecordingSql((call) => {
      const key = `${String(call.parameters[0])}:${String(call.parameters[1])}`;
      if (call.text === MARK_PROCESSED_SQL) processed.add(key);
      return call.text === WAS_PROCESSED_SQL && processed.has(key) ? [{ seen: 1 }] : [];
    });
    let runs = 0;
    const handler = defineHandler({
      name: 'test.once',
      event: 'FileUploaded',
      handle: () => {
        runs += 1;
        return Promise.resolve(ok());
      },
    });
    const dispatcher = new EventDispatcher(
      [handler],
      new SqlProcessedEventStore(sql),
      testPlatform().logger,
    );
    const event = parseDomainEvent(envelope);
    if (!event.ok) throw new Error('fixture must parse');
    const first = await dispatcher.dispatch(event.value, 1);
    const second = await dispatcher.dispatch(event.value, 2);
    expect(first.outcomes).toEqual([{ handlerName: 'test.once', status: 'handled' }]);
    expect(second.outcomes).toEqual([{ handlerName: 'test.once', status: 'skipped_duplicate' }]);
    expect(runs).toBe(1);
  });
});
