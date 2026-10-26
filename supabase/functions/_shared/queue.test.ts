import { describe, expect, it } from 'vitest';
import { NOW, RecordingSql, fileUploadedEnvelope, queueMessage } from './__tests__/support';
import {
  ACKNOWLEDGE_SQL,
  DOMAIN_EVENTS_QUEUE,
  PARK_SQL,
  PgmqEventQueue,
  READ_SQL,
  RELEASE_SQL,
  RETRY_SQL,
} from './queue';

const EVENT_ID = '33333333-3333-4333-8333-333333333333';

describe('PgmqEventQueue', () => {
  it('reads with the visibility timeout and batch size, and maps pgmq rows', async () => {
    const envelope = fileUploadedEnvelope();
    const sql = new RecordingSql(() => [
      { msg_id: '42', read_ct: 3, enqueued_at: new Date(NOW), message: envelope },
      { msg_id: 43, read_ct: '1', enqueued_at: NOW, message: { id: 'x' } },
    ]);
    const messages = await new PgmqEventQueue(sql).read(25, 60);
    expect(sql.calls).toEqual([{ text: READ_SQL, parameters: [DOMAIN_EVENTS_QUEUE, 60, 25] }]);
    expect(messages).toEqual([
      { messageId: '42', readCount: 3, enqueuedAt: new Date(NOW), body: envelope },
      { messageId: '43', readCount: 1, enqueuedAt: new Date(NOW), body: { id: 'x' } },
    ]);
  });

  it('refuses a row that is not a pgmq message', async () => {
    const sql = new RecordingSql(() => [{ msg_id: '1' }]);
    await expect(new PgmqEventQueue(sql).read(1, 60)).rejects.toThrow();
  });

  it('acknowledges by archiving and stamping the outbox row in one statement', async () => {
    const sql = new RecordingSql();
    await new PgmqEventQueue(sql).acknowledge(queueMessage({}, 2, '42'), EVENT_ID);
    expect(sql.calls).toEqual([
      { text: ACKNOWLEDGE_SQL, parameters: [DOMAIN_EVENTS_QUEUE, '42', EVENT_ID, 2] },
    ]);
    expect(ACKNOWLEDGE_SQL).toContain('pgmq.archive($1::text, $2::bigint)');
    expect(ACKNOWLEDGE_SQL).toContain('dispatched_at = now(), last_error = null');
  });

  it('delays a retry by whole seconds and keeps the reason on the outbox row', async () => {
    const sql = new RecordingSql();
    await new PgmqEventQueue(sql).retryLater(queueMessage({}, 4, '7'), EVENT_ID, 120.4, 'h: BOOM');
    expect(sql.calls).toEqual([
      { text: RETRY_SQL, parameters: [DOMAIN_EVENTS_QUEUE, '7', EVENT_ID, 'h: BOOM', 4, 120] },
    ]);
    expect(RETRY_SQL).toContain('pgmq.set_vt($1::text, $2::bigint, $6::integer)');
  });

  it('parks with a `parked:` reason so parked rows are easy to find', async () => {
    const sql = new RecordingSql();
    await new PgmqEventQueue(sql).park(queueMessage({}, 10, '9'), null, 'after 10 attempts: h: X');
    expect(sql.calls).toEqual([
      {
        text: PARK_SQL,
        parameters: [DOMAIN_EVENTS_QUEUE, '9', null, 'parked: after 10 attempts: h: X', 10],
      },
    ]);
    expect(PARK_SQL).toContain('pgmq.archive($1::text, $2::bigint)');
  });

  it('releases a message by making it visible at once', async () => {
    const sql = new RecordingSql();
    await new PgmqEventQueue(sql, 'other_queue').release(queueMessage({}, 1, '5'));
    expect(sql.calls).toEqual([{ text: RELEASE_SQL, parameters: ['other_queue', '5'] }]);
  });

  it('lets a failing statement surface to the worker loop', async () => {
    const sql = new RecordingSql(() => new Error('connection refused'));
    await expect(new PgmqEventQueue(sql).acknowledge(queueMessage({}), EVENT_ID)).rejects.toThrow(
      'connection refused',
    );
  });
});
