import { err, ok, type AsyncResult, type Page, type PageRequest } from '@pravah/kernel';
import { ADMIN_ACTIONS } from '../../domain/admin-action';
import { PlatformAdminErrors } from '../../domain/errors';
import {
  webhookState,
  type FailedOutboxEvent,
  type WebhookLog,
  type WebhookLogFilter,
} from '../../domain/operations';
import {
  type AdminWriteMeta,
  type OutboxMonitor,
  type RetriedEvent,
  type SystemHealthProbe,
  type WebhookLogReader,
} from '../../domain/ports';
import { type JobHealth, type SystemHealthSnapshot } from '../../domain/system-health';
import { type InMemoryPlatformAdminDatabase, type StoredOutboxEvent } from './database';
import { keysetPage } from './keyset';

const DAY_MS = 86_400_000;

function failed(e: StoredOutboxEvent): e is StoredOutboxEvent & { lastError: string } {
  return e.dispatchedAt === null && e.lastError !== null;
}

/** Computes the same facts as `admin_system_health()` from the in-memory tables. */
export class InMemorySystemHealthProbe implements SystemHealthProbe {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  snapshot(): AsyncResult<SystemHealthSnapshot> {
    const now = this.db.now;
    const pending = [...this.db.outbox.values()].filter((e) => e.dispatchedAt === null);
    const oldest = pending.reduce<Date | null>(
      (min, e) => (min === null || e.createdAt < min ? e.createdAt : min),
      null,
    );
    const byName = new Map<string, JobHealth>();
    const runs = [...this.db.jobRuns.values()].sort(
      (a, b) => b.startedAt.getTime() - a.startedAt.getTime(),
    );
    for (const run of runs) {
      const seen = byName.get(run.name);
      const failure =
        run.status === 'failed' && now.getTime() - run.startedAt.getTime() < DAY_MS ? 1 : 0;
      const running = run.status === 'running' ? 1 : 0;
      byName.set(
        run.name,
        seen === undefined
          ? {
              name: run.name,
              lastStatus: run.status,
              lastStartedAt: run.startedAt,
              lastFinishedAt: run.finishedAt,
              failuresLast24h: failure,
              running,
            }
          : {
              ...seen,
              failuresLast24h: seen.failuresLast24h + failure,
              running: seen.running + running,
            },
      );
    }
    return Promise.resolve(
      ok({
        generatedAt: now,
        queue: this.db.queue,
        outbox: {
          undispatched: pending.length,
          failed: pending.filter(failed).length,
          oldestUndispatchedAt: oldest,
        },
        cron: this.db.cron,
        jobs: [...byName.values()].sort((a, b) => a.name.localeCompare(b.name)),
      }),
    );
  }
}

/** Failed outbox events and their retry, like `admin_list_failed_events` / `admin_retry_event`. */
export class InMemoryOutboxMonitor implements OutboxMonitor {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  listFailed(page: PageRequest): AsyncResult<Page<FailedOutboxEvent>> {
    const rows: FailedOutboxEvent[] = [...this.db.outbox.values()].filter(failed).map((e) => ({
      id: e.id,
      name: e.name,
      version: e.version,
      organizationId: e.organizationId,
      occurredAt: e.occurredAt,
      attempts: e.attempts,
      lastError: e.lastError,
      createdAt: e.createdAt,
    }));
    return Promise.resolve(keysetPage(rows, (e) => ({ at: e.createdAt, id: e.id }), 'desc', page));
  }

  async retry(eventId: string, meta: AdminWriteMeta): AsyncResult<RetriedEvent> {
    const event = this.db.outbox.get(eventId);
    if (event === undefined) return err(PlatformAdminErrors.EventNotFound({ eventId }));
    if (!failed(event)) return err(PlatformAdminErrors.EventNotFailed({ eventId }));
    const recorded = await this.db.recordAudited({
      meta,
      action: ADMIN_ACTIONS.outboxEventRetried,
      targetType: 'outbox_event',
      targetId: eventId,
      organizationId: event.organizationId,
      before: { attempts: event.attempts, lastError: event.lastError },
      after: { attempts: 0, lastError: null, name: event.name },
    });
    if (!recorded.ok) return recorded;
    const stored: StoredOutboxEvent = event;
    stored.attempts = 0;
    stored.lastError = null;
    return ok({ eventId, requeued: this.db.queue.available });
  }
}

/** Webhook logs a test seeded (`payment_events` belongs to the payments module). */
export class InMemoryWebhookLogReader implements WebhookLogReader {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  list(filter: WebhookLogFilter, page: PageRequest): AsyncResult<Page<WebhookLog>> {
    const rows = this.db.webhookLogs.filter(
      (w) =>
        (filter.provider === undefined || w.provider === filter.provider) &&
        (filter.eventType === undefined || w.eventType === filter.eventType) &&
        (filter.state === undefined || webhookState(w) === filter.state),
    );
    return Promise.resolve(keysetPage(rows, (w) => ({ at: w.receivedAt, id: w.id }), 'desc', page));
  }
}
