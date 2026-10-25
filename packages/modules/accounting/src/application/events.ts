import {
  JournalPosted,
  PeriodLocked,
  PeriodUnlocked,
  type EventEnvelope,
  type EventPublisher,
} from '@pravah/events';
import { type Clock, type IdGenerator, type UserId } from '@pravah/kernel';
import { type Journal } from '../domain/journal';
import { type AccountingPeriod } from '../domain/period';

export interface EventMetaInput {
  readonly ids: IdGenerator;
  readonly clock: Clock;
  readonly actorId: UserId | null;
  readonly correlationId: string;
  readonly causationId?: string | null;
}

function meta(organizationId: string, input: EventMetaInput) {
  return {
    id: input.ids.next(),
    occurredAt: input.clock.now(),
    organizationId,
    actorId: input.actorId,
    correlationId: input.correlationId,
    causationId: input.causationId ?? null,
  };
}

/** Same payload `app.acct_post` appends in SQL. */
export function journalPostedEvent(journal: Journal, input: EventMetaInput): EventEnvelope {
  const p = journal.snapshot();
  return JournalPosted.create(
    {
      organizationId: p.organizationId,
      journalId: p.id,
      sourceType: p.sourceType ?? 'manual',
      sourceId: p.sourceId,
      postedAt: (p.postedAt ?? input.clock.now()).toISOString(),
      totalDebit: journal.totalDebit().toJSON(),
    },
    meta(p.organizationId, input),
  );
}

export function periodLockedEvent(period: AccountingPeriod, input: EventMetaInput): EventEnvelope {
  return PeriodLocked.create(
    {
      organizationId: period.organizationId,
      periodId: period.id,
      lockedAt: (period.lockedAt ?? input.clock.now()).toISOString(),
    },
    meta(period.organizationId, input),
  );
}

export function periodUnlockedEvent(
  period: AccountingPeriod,
  input: EventMetaInput,
): EventEnvelope {
  return PeriodUnlocked.create(
    {
      organizationId: period.organizationId,
      periodId: period.id,
      unlockedAt: input.clock.now().toISOString(),
    },
    meta(period.organizationId, input),
  );
}

/**
 * The SQL functions already appended these events inside their transaction (ADR-0005); the
 * Supabase composition injects a no-op publisher, the in-memory one dispatches to subscribers.
 */
export async function publishAll(
  publisher: EventPublisher,
  events: readonly EventEnvelope[],
): Promise<void> {
  if (events.length > 0) await publisher.publish(events);
}
