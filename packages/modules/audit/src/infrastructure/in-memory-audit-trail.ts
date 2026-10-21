import {
  ok,
  pageFromRows,
  type ActorContext,
  type AsyncResult,
  type Clock,
  type IdGenerator,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import { AUDIT_ACTIONS, AUDIT_SUBJECT_TYPES } from '../domain/actions';
import {
  prepareAuditEntry,
  type AuditEntry,
  type AuditEntryId,
  type AuditRecordInput,
  type NewAuditEntry,
} from '../domain/audit-entry';
import {
  type AuditEntryQuery,
  type AuditFilter,
  type AuditRetention,
  type AuditTrail,
  type PurgeOutcome,
} from '../domain/ports';
import { createRetentionPolicy, isExpired, type RetentionPolicy } from '../domain/retention';
import {
  compareKeysetDesc,
  decodeKeysetCursor,
  encodeKeysetCursor,
  isAfterPosition,
} from './keyset-cursor';

export interface InMemoryAuditTrailDeps {
  readonly clock: Clock;
  readonly ids: IdGenerator;
}

function matches(entry: AuditEntry, filter: AuditFilter): boolean {
  if (filter.scope === 'organization' && entry.organizationId !== filter.organizationId)
    return false;
  if (filter.scope === 'platform' && entry.organizationId !== null) return false;
  if (filter.actorId !== undefined && entry.actorId !== filter.actorId) return false;
  if (filter.actorType !== undefined && entry.actorType !== filter.actorType) return false;
  if (filter.action !== undefined && entry.action !== filter.action) return false;
  if (filter.actionPrefix !== undefined && !entry.action.startsWith(filter.actionPrefix))
    return false;
  if (filter.subjectType !== undefined && entry.subjectType !== filter.subjectType) return false;
  if (filter.subjectId !== undefined && entry.subjectId !== filter.subjectId) return false;
  if (filter.correlationId !== undefined && entry.correlationId !== filter.correlationId)
    return false;
  if (filter.from !== undefined && entry.occurredAt.getTime() < filter.from.getTime()) return false;
  if (filter.to !== undefined && entry.occurredAt.getTime() >= filter.to.getTime()) return false;
  return true;
}

/**
 * Append-only store for tests, demos and other modules' tests. Mirrors the SQL functions: event
 * ids deduplicate, purges record themselves, nothing is ever updated.
 */
export class InMemoryAuditTrail implements AuditTrail, AuditEntryQuery, AuditRetention {
  private readonly store: AuditEntry[] = [];

  constructor(private readonly deps: InMemoryAuditTrailDeps) {}

  /** Every entry recorded so far, oldest first. */
  get entries(): readonly AuditEntry[] {
    return this.store;
  }

  record(input: AuditRecordInput, ctx: ActorContext): AsyncResult<AuditEntry> {
    const prepared = prepareAuditEntry(input, ctx);
    if (!prepared.ok) return Promise.resolve(prepared);
    return Promise.resolve(ok(this.append(prepared.value)));
  }

  list(filter: AuditFilter, page: PageRequest): AsyncResult<Page<AuditEntry>> {
    const cursor = decodeKeysetCursor(page.cursor);
    if (!cursor.ok) return Promise.resolve(cursor);
    const position = cursor.value;
    const rows = this.store
      .filter((entry) => matches(entry, filter))
      .map((entry) => ({ entry, key: { at: entry.occurredAt, id: entry.id } }))
      .filter(({ key }) => position === null || isAfterPosition(key, position))
      .sort((a, b) => compareKeysetDesc(a.key, b.key))
      .slice(0, page.limit + 1)
      .map(({ entry }) => entry);
    return Promise.resolve(
      ok(
        pageFromRows(rows, page.limit, (row) =>
          encodeKeysetCursor({ at: row.occurredAt, id: row.id }),
        ),
      ),
    );
  }

  findById(
    id: AuditEntryId,
    filter: Pick<AuditFilter, 'scope' | 'organizationId'>,
  ): AsyncResult<AuditEntry | null> {
    const found = this.store.find((entry) => entry.id === id && matches(entry, filter));
    return Promise.resolve(ok(found ?? null));
  }

  purgeExpired(policy: RetentionPolicy): AsyncResult<PurgeOutcome> {
    // The SQL function enforces the floors itself; the fake must be just as strict.
    const valid = createRetentionPolicy(policy);
    if (!valid.ok) return Promise.resolve(valid);
    const now = this.deps.clock.now();
    const keep = this.store.filter((entry) => !isExpired(policy, entry, now));
    const deleted = this.store.length - keep.length;
    this.store.length = 0;
    this.store.push(...keep);
    if (deleted > 0) {
      this.append({
        organizationId: null,
        actorId: null,
        actorType: 'system',
        action: AUDIT_ACTIONS.purged,
        subjectType: AUDIT_SUBJECT_TYPES.auditLog,
        subjectId: 'retention',
        before: null,
        after: { deleted, defaultDays: policy.defaultDays, financialDays: policy.financialDays },
        diff: null,
        ip: null,
        device: null,
        correlationId: `purge-${now.toISOString()}`,
        eventId: null,
        occurredAt: now,
      });
    }
    return Promise.resolve(ok({ deleted }));
  }

  private append(entry: NewAuditEntry): AuditEntry {
    if (entry.eventId !== null) {
      const existing = this.store.find(
        (e) => e.eventId === entry.eventId && e.action === entry.action,
      );
      if (existing) return existing;
    }
    const stored: AuditEntry = { ...entry, id: this.deps.ids.next<'AuditEntryId'>() };
    this.store.push(stored);
    return stored;
  }
}
