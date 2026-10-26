import { parseDomainEvent } from '@pravah/events';
import { CommonErrors } from '@pravah/kernel';
import { type WorkerSession } from './container';
import { FunctionErrors } from './errors';
import { correlationIdFor, errorResponse, json, requireJobSecret } from './http';
import { type Platform } from './platform';
import { drainQueue, type WorkerPolicy } from './worker-core';

export interface EventWorkerDeps {
  readonly jobSecret: string;
  readonly policy: WorkerPolicy;
  readonly platform: Platform;
  /** The queue, dispatcher and connection of one request. */
  openSession(correlationId: string): WorkerSession;
}

/**
 * `POST /functions/v1/event-worker` with `X-Job-Secret`: drains pgmq `domain_events` until it is
 * empty or the time budget is spent, and answers with the run's counters. pg_cron calls it every
 * 10 seconds; operators may call it by hand to drain a backlog sooner.
 */
export function createEventWorkerHandler(
  deps: EventWorkerDeps,
): (request: Request) => Promise<Response> {
  return async (request) => {
    const correlationId = correlationIdFor(request, deps.platform.ids);
    if (request.method !== 'POST') {
      return errorResponse(FunctionErrors.MethodNotAllowed({ allowed: ['POST'] }), correlationId);
    }
    const authorized = requireJobSecret(request, deps.jobSecret);
    if (!authorized.ok) return errorResponse(authorized.error, correlationId);

    const logger = deps.platform.logger.child({ correlationId });
    const session = deps.openSession(correlationId);
    try {
      const report = await drainQueue(
        {
          queue: session.queue,
          parse: parseDomainEvent,
          dispatch: (event, attempt) => session.dispatcher.dispatch(event, attempt),
          clock: deps.platform.clock,
          logger,
        },
        deps.policy,
      );
      logger.info('event worker run', { ...report });
      return json({ ok: true, correlationId, ...report });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      logger.error('event worker run failed', { reason: message });
      return errorResponse(CommonErrors.Unexpected({ cause: message }), correlationId);
    } finally {
      await session.close().catch((cause: unknown) => {
        logger.warn('closing the database connection failed', {
          reason: cause instanceof Error ? cause.message : String(cause),
        });
      });
    }
  };
}
