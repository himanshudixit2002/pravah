import {
  EventDispatcher,
  InMemoryProcessedEventStore,
  defineHandler,
  parseDomainEvent,
  type AnyEventHandler,
  type DispatchReport,
  type ProcessedEventStore,
} from '@pravah/events';
import { CommonErrors, err, ok } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  FakeQueue,
  fileUploadedEnvelope,
  queueMessage,
  testPlatform,
  type TestPlatform,
} from './__tests__/support';
import {
  DEFAULT_WORKER_POLICY,
  MAX_REASON_LENGTH,
  backoffSeconds,
  decide,
  describeFailure,
  drainQueue,
  eventIdOf,
  type MessageOutcome,
  type WorkerPolicy,
} from './worker-core';

const policy: WorkerPolicy = { ...DEFAULT_WORKER_POLICY, batchSize: 2 };

function report(statuses: readonly ('handled' | 'failed')[]): DispatchReport {
  return {
    eventId: 'e1',
    eventName: 'FileUploaded',
    outcomes: statuses.map((status, index) =>
      status === 'failed'
        ? { handlerName: `h${index}`, status, errorCode: 'BOOM', errorMessage: 'it broke' }
        : { handlerName: `h${index}`, status },
    ),
    allSucceeded: statuses.every((s) => s !== 'failed'),
  };
}

const dispatched = (statuses: readonly ('handled' | 'failed')[]): MessageOutcome => ({
  kind: 'dispatched',
  report: report(statuses),
});

describe('backoffSeconds', () => {
  it('doubles from the base and stops at the cap', () => {
    const delays = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((a) => backoffSeconds(a, policy));
    expect(delays).toEqual([15, 30, 60, 120, 240, 480, 960, 1920, 3600, 3600]);
  });

  it('treats a missing attempt count as the first attempt and never overflows', () => {
    expect(backoffSeconds(0, policy)).toBe(15);
    expect(backoffSeconds(5_000, policy)).toBe(3600);
  });
});

describe('decide', () => {
  it('acknowledges when every handler succeeded, or when nobody subscribes', () => {
    expect(decide(dispatched(['handled', 'handled']), 1, policy)).toEqual({ kind: 'acknowledge' });
    expect(decide(dispatched([]), 1, policy)).toEqual({ kind: 'acknowledge' });
  });

  it('retries a failed handler with backoff and names it in the reason', () => {
    expect(decide(dispatched(['handled', 'failed']), 3, policy)).toEqual({
      kind: 'retry',
      delaySeconds: 60,
      reason: 'h1: BOOM it broke',
    });
  });

  it('parks on the last allowed attempt', () => {
    expect(decide(dispatched(['failed']), 10, policy)).toEqual({
      kind: 'park',
      reason: 'after 10 attempts: h0: BOOM it broke',
    });
  });

  it('parks a malformed envelope or payload at once: it can never become valid', () => {
    const invalid: MessageOutcome = {
      kind: 'rejected',
      error: CommonErrors.ValidationFailed({}, 'Some fields are invalid'),
    };
    expect(decide(invalid, 1, policy)).toEqual({
      kind: 'park',
      reason: 'VALIDATION_FAILED: Some fields are invalid',
    });
    const parsed = parseDomainEvent({ ...fileUploadedEnvelope(), payload: { fileId: 'nope' } });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      const decision = decide({ kind: 'rejected', error: parsed.error }, 1, policy);
      expect(decision.kind).toBe('park');
    }
  });

  it('retries an event this worker does not know yet, until the last attempt', () => {
    const parsed = parseDomainEvent({ ...fileUploadedEnvelope(), name: 'FutureEvent' });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      const outcome: MessageOutcome = { kind: 'rejected', error: parsed.error };
      expect(decide(outcome, 2, policy)).toMatchObject({ kind: 'retry', delaySeconds: 30 });
      expect(decide(outcome, 10, policy)).toMatchObject({ kind: 'park' });
    }
  });

  it('retries when dispatching itself crashed', () => {
    expect(decide({ kind: 'crashed', message: 'connection reset' }, 1, policy)).toEqual({
      kind: 'retry',
      delaySeconds: 15,
      reason: 'DISPATCH_CRASHED: connection reset',
    });
  });

  it('keeps reasons short enough for the outbox row', () => {
    const reason = describeFailure({ kind: 'crashed', message: 'x'.repeat(5_000) });
    expect(reason?.length).toBe(MAX_REASON_LENGTH);
    expect(reason?.endsWith('...')).toBe(true);
  });
});

describe('eventIdOf', () => {
  it('reads a well-formed id and ignores anything else', () => {
    const body = fileUploadedEnvelope();
    expect(eventIdOf(body)).toBe(body.id);
    expect(eventIdOf({ id: 'not-a-uuid' })).toBeNull();
    expect(eventIdOf('text')).toBeNull();
    expect(eventIdOf(null)).toBeNull();
  });
});

interface World {
  readonly platform: TestPlatform;
  readonly queue: FakeQueue;
  readonly attempts: number[];
  drain(overrides?: Partial<WorkerPolicy>): ReturnType<typeof drainQueue>;
}

function world(
  bodies: readonly { readonly body: unknown; readonly readCount?: number }[],
  handlers: readonly AnyEventHandler[],
  options: {
    readonly processed?: ProcessedEventStore;
    readonly beforeDispatch?: (platform: TestPlatform) => void;
  } = {},
): World {
  const platform = testPlatform();
  const queue = new FakeQueue(
    bodies.map((b, index) => queueMessage(b.body, b.readCount ?? 1, String(index + 1))),
  );
  const dispatcher = new EventDispatcher(
    handlers,
    options.processed ?? new InMemoryProcessedEventStore(),
    platform.logger,
  );
  const attempts: number[] = [];
  return {
    platform,
    queue,
    attempts,
    drain: (overrides = {}) =>
      drainQueue(
        {
          queue,
          parse: parseDomainEvent,
          dispatch: (event, attempt) => {
            attempts.push(attempt);
            options.beforeDispatch?.(platform);
            return dispatcher.dispatch(event, attempt);
          },
          clock: platform.clock,
          logger: platform.logger,
        },
        { ...policy, ...overrides },
      ),
  };
}

const succeeds = defineHandler({
  name: 'test.succeeds',
  event: 'FileUploaded',
  handle: () => Promise.resolve(ok()),
});

const fails = defineHandler({
  name: 'test.fails',
  event: 'FileUploaded',
  handle: () => Promise.resolve(err(CommonErrors.NotFound({}, 'organization is gone'))),
});

describe('drainQueue', () => {
  it('stops after one read when the queue is empty', async () => {
    const w = world([], [succeeds]);
    const result = await w.drain();
    expect(result).toMatchObject({
      batches: 1,
      read: 0,
      acknowledged: 0,
      stoppedBy: 'queue_empty',
    });
    expect(w.queue.reads).toEqual([{ batchSize: 2, visibilityTimeoutSeconds: 60 }]);
  });

  it('reads batch after batch until a short batch shows the queue is drained', async () => {
    const bodies = [1, 2, 3, 4, 5].map(() => ({ body: fileUploadedEnvelope() }));
    const w = world(bodies, [succeeds]);
    const result = await w.drain();
    expect(result).toMatchObject({ batches: 3, read: 5, acknowledged: 5, retried: 0, parked: 0 });
    expect(w.queue.acknowledged.map((a) => a.eventId)).toEqual(
      bodies.map((b) => (b.body as { id: string }).id),
    );
  });

  it('reads again after a full batch and stops on the empty one', async () => {
    const w = world(
      [{ body: fileUploadedEnvelope() }, { body: fileUploadedEnvelope() }],
      [succeeds],
    );
    const result = await w.drain();
    expect(result).toMatchObject({
      batches: 2,
      read: 2,
      acknowledged: 2,
      stoppedBy: 'queue_empty',
    });
  });

  it('acknowledges an event nobody subscribes to', async () => {
    const w = world([{ body: fileUploadedEnvelope() }], []);
    expect(await w.drain()).toMatchObject({ acknowledged: 1 });
  });

  it('schedules a retry with backoff when a handler fails, keeping the outbox id', async () => {
    const envelope = fileUploadedEnvelope();
    const w = world([{ body: envelope, readCount: 2 }], [succeeds, fails]);
    const result = await w.drain();
    expect(result).toMatchObject({ retried: 1, acknowledged: 0 });
    expect(w.queue.retried).toEqual([
      {
        messageId: '1',
        eventId: envelope.id,
        delaySeconds: 30,
        reason: 'test.fails: NOT_FOUND organization is gone',
      },
    ]);
    expect(w.attempts).toEqual([2]);
  });

  it('parks an event that still fails on its tenth delivery', async () => {
    const envelope = fileUploadedEnvelope();
    const w = world([{ body: envelope, readCount: 10 }], [fails]);
    expect(await w.drain()).toMatchObject({ parked: 1 });
    expect(w.queue.parked[0]?.reason).toMatch(/^after 10 attempts: test\.fails: NOT_FOUND/);
    expect(w.queue.parked[0]?.eventId).toBe(envelope.id);
  });

  it('parks an invalid payload at once and never calls a handler', async () => {
    const envelope = fileUploadedEnvelope({ payload: { fileId: 42 } });
    const w = world([{ body: envelope }], [succeeds]);
    expect(await w.drain()).toMatchObject({ parked: 1 });
    expect(w.queue.parked[0]).toMatchObject({ eventId: envelope.id });
    expect(w.queue.parked[0]?.reason).toMatch(/^EVENT_PAYLOAD_INVALID/);
    expect(w.attempts).toEqual([]);
  });

  it('parks a body that is not an envelope, with no outbox id to update', async () => {
    const w = world([{ body: 'garbage' }], [succeeds]);
    await w.drain();
    expect(w.queue.parked).toHaveLength(1);
    expect(w.queue.parked[0]).toMatchObject({ messageId: '1', eventId: null });
    expect(w.queue.parked[0]?.reason).toMatch(/^VALIDATION_FAILED/);
  });

  it('runs a handler once even when the queue delivers the event twice', async () => {
    let calls = 0;
    const counting = defineHandler({
      name: 'test.counting',
      event: 'FileUploaded',
      handle: () => {
        calls += 1;
        return Promise.resolve(ok());
      },
    });
    const envelope = fileUploadedEnvelope();
    const w = world([{ body: envelope }, { body: envelope, readCount: 2 }], [counting]);
    expect(await w.drain()).toMatchObject({ acknowledged: 2 });
    expect(calls).toBe(1);
  });

  it('retries when the processed-event store is unreachable', async () => {
    const broken: ProcessedEventStore = {
      wasProcessed: () => Promise.reject(new Error('connection reset')),
      markProcessed: () => Promise.resolve(),
    };
    const w = world([{ body: fileUploadedEnvelope() }], [succeeds], { processed: broken });
    expect(await w.drain()).toMatchObject({ retried: 1 });
    expect(w.queue.retried[0]?.reason).toBe('DISPATCH_CRASHED: connection reset');
  });

  it('releases the rest of the batch once the time budget is spent', async () => {
    const bodies = [1, 2].map(() => ({ body: fileUploadedEnvelope() }));
    const w = world(bodies, [succeeds], {
      beforeDispatch: (platform) => platform.clock.advance(9_000),
    });
    const result = await w.drain({ timeBudgetMs: 8_000 });
    expect(result).toMatchObject({
      batches: 1,
      acknowledged: 1,
      released: 1,
      stoppedBy: 'time_budget',
    });
    expect(w.queue.released).toEqual(['2']);
    expect(result.durationMs).toBe(9_000);
  });

  it('does not read at all when the budget is already spent', async () => {
    const w = world([{ body: fileUploadedEnvelope() }], [succeeds]);
    const result = await w.drain({ timeBudgetMs: 0 });
    expect(result).toMatchObject({ batches: 0, read: 0, stoppedBy: 'time_budget' });
    expect(w.queue.reads).toEqual([]);
  });

  it('aborts the run when the queue itself fails', async () => {
    const w = world([{ body: fileUploadedEnvelope() }], [succeeds]);
    w.queue.failOn = 'acknowledge';
    await expect(w.drain()).rejects.toThrow('archive failed');
  });

  it('logs a retry as a warning and a parked event as an error', async () => {
    const w = world(
      [{ body: fileUploadedEnvelope() }, { body: fileUploadedEnvelope(), readCount: 10 }],
      [fails],
    );
    await w.drain();
    const workerMessages = ['event delivered', 'event delivery failed, will retry', 'event parked'];
    const levels = w.platform.logger.records
      .filter((r) => workerMessages.includes(r.message))
      .map((r) => `${r.level}:${r.message}`);
    expect(levels).toEqual(['warn:event delivery failed, will retry', 'error:event parked']);
  });
});
