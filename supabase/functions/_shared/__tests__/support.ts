import { type EventEnvelope } from '@pravah/events';
import {
  FixedClock,
  MemoryLogger,
  SeededRandomnessSource,
  SequentialIdGenerator,
} from '@pravah/kernel';
import { type Platform } from '../platform';
import { type SqlClient, type SqlParameter, type SqlRow } from '../sql';
import { type EventQueue, type QueueMessage } from '../worker-core';

export const NOW = '2026-10-26T06:30:00.000Z';
export const ORG_ID = '11111111-1111-4111-8111-111111111111';
export const FILE_ID = '22222222-2222-4222-8222-222222222222';

export interface TestPlatform extends Platform {
  readonly clock: FixedClock;
  readonly logger: MemoryLogger;
}

export function testPlatform(): TestPlatform {
  return {
    clock: new FixedClock(NOW),
    ids: new SequentialIdGenerator(),
    random: new SeededRandomnessSource(7),
    logger: new MemoryLogger(),
  };
}

let envelopeCounter = 0;

/** A valid `FileUploaded` envelope (no finished module subscribes to it). */
export function fileUploadedEnvelope(overrides: Partial<EventEnvelope> = {}): EventEnvelope {
  envelopeCounter += 1;
  return {
    id: `00000000-0000-4000-8000-${envelopeCounter.toString(16).padStart(12, '0')}`,
    name: 'FileUploaded',
    version: 1,
    occurredAt: NOW,
    organizationId: ORG_ID,
    actorId: null,
    correlationId: 'corr-test-0001',
    causationId: null,
    payload: {
      organizationId: ORG_ID,
      fileId: FILE_ID,
      ownerType: 'organization',
      ownerId: ORG_ID,
      contentType: 'image/png',
      sizeBytes: 1024,
      visibility: 'public',
    },
    ...overrides,
  };
}

export function queueMessage(body: unknown, readCount = 1, messageId = '1'): QueueMessage {
  return { messageId, readCount, enqueuedAt: new Date(NOW), body };
}

/** An in-memory `EventQueue` that records what the worker told it. */
export class FakeQueue implements EventQueue {
  readonly reads: { readonly batchSize: number; readonly visibilityTimeoutSeconds: number }[] = [];
  readonly acknowledged: { readonly messageId: string; readonly eventId: string | null }[] = [];
  readonly retried: {
    readonly messageId: string;
    readonly eventId: string | null;
    readonly delaySeconds: number;
    readonly reason: string;
  }[] = [];
  readonly parked: {
    readonly messageId: string;
    readonly eventId: string | null;
    readonly reason: string;
  }[] = [];
  readonly released: string[] = [];
  failOn: 'read' | 'acknowledge' | null = null;

  constructor(private readonly pending: QueueMessage[] = []) {}

  read(batchSize: number, visibilityTimeoutSeconds: number): Promise<readonly QueueMessage[]> {
    if (this.failOn === 'read') return Promise.reject(new Error('queue unreachable'));
    this.reads.push({ batchSize, visibilityTimeoutSeconds });
    return Promise.resolve(this.pending.splice(0, batchSize));
  }

  acknowledge(message: QueueMessage, eventId: string | null): Promise<void> {
    if (this.failOn === 'acknowledge') return Promise.reject(new Error('archive failed'));
    this.acknowledged.push({ messageId: message.messageId, eventId });
    return Promise.resolve();
  }

  retryLater(
    message: QueueMessage,
    eventId: string | null,
    delaySeconds: number,
    reason: string,
  ): Promise<void> {
    this.retried.push({ messageId: message.messageId, eventId, delaySeconds, reason });
    return Promise.resolve();
  }

  park(message: QueueMessage, eventId: string | null, reason: string): Promise<void> {
    this.parked.push({ messageId: message.messageId, eventId, reason });
    return Promise.resolve();
  }

  release(message: QueueMessage): Promise<void> {
    this.released.push(message.messageId);
    return Promise.resolve();
  }
}

export interface SqlCall {
  readonly text: string;
  readonly parameters: readonly SqlParameter[];
}

/** A `SqlClient` that records statements and answers with scripted rows (or a scripted failure). */
export class RecordingSql implements SqlClient {
  readonly calls: SqlCall[] = [];
  ended = false;

  constructor(private readonly respond: (call: SqlCall) => readonly SqlRow[] | Error = () => []) {}

  query(text: string, parameters: readonly SqlParameter[] = []): Promise<readonly SqlRow[]> {
    const call = { text, parameters };
    this.calls.push(call);
    const answer = this.respond(call);
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  }

  end(): Promise<void> {
    this.ended = true;
    return Promise.resolve();
  }
}
