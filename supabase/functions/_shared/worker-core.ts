import { type AnyDomainEvent, type DispatchReport } from '@pravah/events';
import { isUuid, type Clock, type DomainError, type Logger, type Result } from '@pravah/kernel';

/** One delivery of an outbox event, as the queue hands it out. */
export interface QueueMessage {
  /** The queue's own id (pgmq `msg_id`, a bigint carried as text). */
  readonly messageId: string;
  /** Deliveries so far, this one included; it is the handlers' `attempt`. */
  readonly readCount: number;
  readonly enqueuedAt: Date;
  /** The event envelope exactly as `app.append_event` stored it; untrusted until parsed. */
  readonly body: unknown;
}

/**
 * Port over the transport (pgmq `domain_events` in production). Each method records the outcome on
 * the event's outbox row too, so `outbox_events` stays the place to look an event up.
 */
export interface EventQueue {
  read(batchSize: number, visibilityTimeoutSeconds: number): Promise<readonly QueueMessage[]>;
  /** Every handler succeeded: archive the message and stamp `dispatched_at`. */
  acknowledge(message: QueueMessage, eventId: string | null): Promise<void>;
  /** Hide the message for `delaySeconds`, then deliver it again; keep the reason on the row. */
  retryLater(
    message: QueueMessage,
    eventId: string | null,
    delaySeconds: number,
    reason: string,
  ): Promise<void>;
  /** Stop retrying: archive the message and keep the reason (`parked: ...`) on the row. */
  park(message: QueueMessage, eventId: string | null, reason: string): Promise<void>;
  /** Make an unprocessed message visible again at once (the time budget ran out). */
  release(message: QueueMessage): Promise<void>;
}

/** Tuning of one worker run; every value comes from the environment with these defaults. */
export interface WorkerPolicy {
  readonly batchSize: number;
  /** How long a read message stays invisible to other workers; must exceed one batch's work. */
  readonly visibilityTimeoutSeconds: number;
  /** The delivery on which a still-failing event is parked (ADR-0004: 10). */
  readonly maxAttempts: number;
  /** No new message is started after this much wall time; the rest of the batch is released. */
  readonly timeBudgetMs: number;
  readonly backoffBaseSeconds: number;
  readonly backoffMaxSeconds: number;
}

export const DEFAULT_WORKER_POLICY: WorkerPolicy = {
  batchSize: 25,
  visibilityTimeoutSeconds: 60,
  maxAttempts: 10,
  timeBudgetMs: 8_000,
  backoffBaseSeconds: 15,
  backoffMaxSeconds: 3_600,
};

/** Longest reason kept on an outbox row. */
export const MAX_REASON_LENGTH = 1_000;

/** Exponential: base, 2x base, 4x base, ... capped (15 s, 30 s, 1 min, ... 1 h with the defaults). */
export function backoffSeconds(attempt: number, policy: WorkerPolicy): number {
  const exponent = Math.max(0, attempt - 1);
  return Math.min(policy.backoffMaxSeconds, policy.backoffBaseSeconds * 2 ** exponent);
}

/** What happened to one message before the queue is told. */
export type MessageOutcome =
  | { readonly kind: 'dispatched'; readonly report: DispatchReport }
  | { readonly kind: 'rejected'; readonly error: DomainError }
  | { readonly kind: 'crashed'; readonly message: string };

export type Decision =
  | { readonly kind: 'acknowledge' }
  | { readonly kind: 'retry'; readonly delaySeconds: number; readonly reason: string }
  | { readonly kind: 'park'; readonly reason: string };

/**
 * A newer producer may emit an event or version this worker does not know yet: retry, so deploying
 * the worker resolves it. A malformed envelope or payload never becomes valid: park at once.
 */
const RETRYABLE_REJECTIONS: ReadonlySet<string> = new Set([
  'EVENT_UNKNOWN',
  'EVENT_VERSION_UNSUPPORTED',
]);

function truncate(text: string): string {
  return text.length <= MAX_REASON_LENGTH ? text : `${text.slice(0, MAX_REASON_LENGTH - 3)}...`;
}

/** Why the outcome is a failure, or `null` when every handler succeeded. */
export function describeFailure(outcome: MessageOutcome): string | null {
  switch (outcome.kind) {
    case 'dispatched': {
      const failed = outcome.report.outcomes.filter((o) => o.status === 'failed');
      if (failed.length === 0) return null;
      return truncate(
        failed
          .map((o) => `${o.handlerName}: ${o.errorCode ?? 'UNEXPECTED'} ${o.errorMessage ?? ''}`)
          .join('; ')
          .trim(),
      );
    }
    case 'rejected':
      return truncate(`${outcome.error.code}: ${outcome.error.message}`);
    case 'crashed':
      return truncate(`DISPATCH_CRASHED: ${outcome.message}`);
  }
}

/** The pure retry policy: acknowledge, back off, or park. */
export function decide(outcome: MessageOutcome, attempt: number, policy: WorkerPolicy): Decision {
  const reason = describeFailure(outcome);
  if (reason === null) return { kind: 'acknowledge' };
  if (outcome.kind === 'rejected' && !RETRYABLE_REJECTIONS.has(outcome.error.code)) {
    return { kind: 'park', reason };
  }
  if (attempt >= policy.maxAttempts) {
    return { kind: 'park', reason: truncate(`after ${attempt} attempts: ${reason}`) };
  }
  return { kind: 'retry', delaySeconds: backoffSeconds(attempt, policy), reason };
}

/** The outbox id of a message, when its envelope carries a well-formed one. */
export function eventIdOf(body: unknown): string | null {
  if (typeof body !== 'object' || body === null || !('id' in body)) return null;
  return isUuid(body.id) ? body.id : null;
}

export interface DrainDeps {
  readonly queue: EventQueue;
  readonly parse: (raw: unknown) => Result<AnyDomainEvent>;
  readonly dispatch: (event: AnyDomainEvent, attempt: number) => Promise<DispatchReport>;
  readonly clock: Clock;
  readonly logger: Logger;
}

export type StopReason = 'queue_empty' | 'time_budget';

export interface DrainReport {
  readonly batches: number;
  readonly read: number;
  readonly acknowledged: number;
  readonly retried: number;
  readonly parked: number;
  readonly released: number;
  readonly durationMs: number;
  readonly stoppedBy: StopReason;
}

async function evaluate(deps: DrainDeps, message: QueueMessage): Promise<MessageOutcome> {
  const parsed = deps.parse(message.body);
  if (!parsed.ok) return { kind: 'rejected', error: parsed.error };
  try {
    const report = await deps.dispatch(parsed.value, Math.max(1, message.readCount));
    return { kind: 'dispatched', report };
  } catch (cause) {
    // The dispatcher isolates handler failures; only its processed-event store can throw here.
    return { kind: 'crashed', message: cause instanceof Error ? cause.message : String(cause) };
  }
}

async function apply(
  deps: DrainDeps,
  message: QueueMessage,
  outcome: MessageOutcome,
  decision: Decision,
): Promise<void> {
  const eventId = outcome.kind === 'dispatched' ? outcome.report.eventId : eventIdOf(message.body);
  const logger = deps.logger.child({
    messageId: message.messageId,
    attempt: message.readCount,
    eventId,
    ...(outcome.kind === 'dispatched' ? { eventName: outcome.report.eventName } : {}),
  });
  switch (decision.kind) {
    case 'acknowledge':
      await deps.queue.acknowledge(message, eventId);
      logger.debug('event delivered', {
        handlers: outcome.kind === 'dispatched' ? outcome.report.outcomes.length : 0,
      });
      return;
    case 'retry':
      await deps.queue.retryLater(message, eventId, decision.delaySeconds, decision.reason);
      logger.warn('event delivery failed, will retry', {
        delaySeconds: decision.delaySeconds,
        reason: decision.reason,
      });
      return;
    case 'park':
      await deps.queue.park(message, eventId, decision.reason);
      logger.error('event parked', { reason: decision.reason });
      return;
  }
}

/**
 * Drains the queue until it is empty or the time budget is spent. Handler failures never abort the
 * run (they become retries or parked events); a failing queue operation does, because the queue is
 * then unreachable and every message read so far reappears after its visibility timeout anyway.
 */
export async function drainQueue(deps: DrainDeps, policy: WorkerPolicy): Promise<DrainReport> {
  const startedAt = deps.clock.now().getTime();
  const elapsed = (): number => deps.clock.now().getTime() - startedAt;
  const counts = { batches: 0, read: 0, acknowledged: 0, retried: 0, parked: 0, released: 0 };
  let stoppedBy: StopReason = 'queue_empty';

  while (stoppedBy === 'queue_empty') {
    if (elapsed() >= policy.timeBudgetMs) {
      stoppedBy = 'time_budget';
      break;
    }
    const batch = await deps.queue.read(policy.batchSize, policy.visibilityTimeoutSeconds);
    counts.batches += 1;
    counts.read += batch.length;
    for (const message of batch) {
      if (stoppedBy === 'time_budget' || elapsed() >= policy.timeBudgetMs) {
        stoppedBy = 'time_budget';
        await deps.queue.release(message);
        counts.released += 1;
        continue;
      }
      const outcome = await evaluate(deps, message);
      const decision = decide(outcome, message.readCount, policy);
      await apply(deps, message, outcome, decision);
      if (decision.kind === 'acknowledge') counts.acknowledged += 1;
      else if (decision.kind === 'retry') counts.retried += 1;
      else counts.parked += 1;
    }
    if (batch.length < policy.batchSize) break;
  }
  return { ...counts, durationMs: elapsed(), stoppedBy };
}
