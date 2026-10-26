import { EventDispatcher, InMemoryProcessedEventStore } from '@pravah/events';
import { describe, expect, it } from 'vitest';
import { FakeQueue, fileUploadedEnvelope, queueMessage, testPlatform } from './__tests__/support';
import { type WorkerSession } from './container';
import { createEventWorkerHandler } from './event-worker';
import { DEFAULT_WORKER_POLICY } from './worker-core';

const SECRET = 'worker-secret-0123456789';

function setup(queue = new FakeQueue()) {
  const platform = testPlatform();
  const sessions: { correlationId: string; closed: boolean }[] = [];
  const handler = createEventWorkerHandler({
    jobSecret: SECRET,
    policy: DEFAULT_WORKER_POLICY,
    platform,
    openSession: (correlationId): WorkerSession => {
      const record = { correlationId, closed: false };
      sessions.push(record);
      return {
        queue,
        dispatcher: new EventDispatcher([], new InMemoryProcessedEventStore(), platform.logger),
        close: () => {
          record.closed = true;
          return Promise.resolve();
        },
      };
    },
  });
  return { handler, sessions, platform, queue };
}

function request(init: RequestInit = {}, headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/functions/v1/event-worker', {
    method: 'POST',
    ...init,
    headers: { 'X-Job-Secret': SECRET, ...headers },
  });
}

describe('event-worker handler', () => {
  it('drains the queue and answers with the run counters', async () => {
    const queue = new FakeQueue([queueMessage(fileUploadedEnvelope())]);
    const { handler, sessions } = setup(queue);
    const response = await handler(request({}, { 'X-Correlation-Id': 'cron:event-worker:1' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      correlationId: 'cron:event-worker:1',
      batches: 1,
      read: 1,
      acknowledged: 1,
      retried: 0,
      parked: 0,
      released: 0,
      durationMs: 0,
      stoppedBy: 'queue_empty',
    });
    expect(sessions).toEqual([{ correlationId: 'cron:event-worker:1', closed: true }]);
  });

  it('refuses a request without the job secret before opening a connection', async () => {
    const { handler, sessions } = setup();
    const response = await handler(request({ headers: {} }, { 'X-Job-Secret': 'wrong' }));
    expect(response.status).toBe(401);
    expect(sessions).toEqual([]);
  });

  it('accepts POST only', async () => {
    const { handler } = setup();
    const response = await handler(request({ method: 'GET' }));
    expect(response.status).toBe(405);
    expect(await response.json()).toMatchObject({ error: { code: 'METHOD_NOT_ALLOWED' } });
  });

  it('answers 500 and still closes the connection when the queue is unreachable', async () => {
    const queue = new FakeQueue();
    queue.failOn = 'read';
    const { handler, sessions, platform } = setup(queue);
    const response = await handler(request());
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ ok: false, error: { code: 'UNEXPECTED' } });
    expect(sessions[0]?.closed).toBe(true);
    expect(platform.logger.records.some((r) => r.message === 'event worker run failed')).toBe(true);
  });
});
