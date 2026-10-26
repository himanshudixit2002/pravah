import {
  err,
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import { ADMIN_ACTIONS } from '../../domain/admin-action';
import { type BlocklistEntry, type NewBlocklistEntry } from '../../domain/blocklist';
import { PlatformAdminErrors } from '../../domain/errors';
import {
  type AdminWriteMeta,
  type RiskResolutionResult,
  type RiskSignalRepository,
  type RiskSignalSink,
} from '../../domain/ports';
import {
  validateNewRiskSignal,
  type NewRiskSignal,
  type RiskSignal,
  type RiskSignalFilter,
} from '../../domain/risk-signal';
import { type InMemoryPlatformAdminDatabase } from './database';
import { keysetPage } from './keyset';

/**
 * The sink rewards and engagement write to in tests and demos. Same rules as
 * `admin_record_risk_signal`: validated, open on arrival, idempotent per `(source, dedupeKey)`.
 */
export class InMemoryRiskSignalSink implements RiskSignalSink {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  /** Every signal recorded so far, oldest first (test helper). */
  get signals(): readonly RiskSignal[] {
    return [...this.db.riskSignals.values()];
  }

  record(signal: NewRiskSignal): AsyncResult<RiskSignal> {
    const valid = validateNewRiskSignal(signal);
    if (!valid.ok) return Promise.resolve(valid);
    const v = valid.value;
    if (v.dedupeKey !== null) {
      const existing = [...this.db.riskSignals.values()].find(
        (s) => s.source === v.source && s.dedupeKey === v.dedupeKey,
      );
      if (existing !== undefined) return Promise.resolve(ok(existing));
    }
    const stored: RiskSignal = {
      id: this.db.deps.ids.next(),
      organizationId: v.organizationId,
      kind: v.kind,
      subjectType: v.subjectType,
      subjectId: v.subjectId,
      customerId: v.customerId,
      score: v.score,
      details: JSON.parse(JSON.stringify(v.details)) as Record<string, unknown>,
      source: v.source,
      dedupeKey: v.dedupeKey,
      status: 'open',
      resolutionNote: null,
      resolvedBy: null,
      resolvedAt: null,
      createdAt: this.db.now,
    };
    this.db.riskSignals.set(stored.id, stored);
    return Promise.resolve(ok(stored));
  }
}

/** Triage over the in-memory `risk_signals`; resolving writes blocklist entries in the same step. */
export class InMemoryRiskSignalRepository implements RiskSignalRepository {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  list(filter: RiskSignalFilter, page: PageRequest): AsyncResult<Page<RiskSignal>> {
    const rows = [...this.db.riskSignals.values()].filter(
      (s) =>
        (filter.status === undefined || s.status === filter.status) &&
        (filter.kind === undefined || s.kind === filter.kind) &&
        (filter.organizationId === undefined || s.organizationId === filter.organizationId) &&
        (filter.minScore === undefined || s.score >= filter.minScore),
    );
    return Promise.resolve(
      keysetPage(rows, (s) => ({ rank: s.score, at: s.createdAt, id: s.id }), 'desc', page),
    );
  }

  findById(id: string): AsyncResult<RiskSignal | null> {
    return Promise.resolve(ok(this.db.riskSignals.get(id) ?? null));
  }

  async resolve(
    resolved: RiskSignal,
    blocks: readonly NewBlocklistEntry[],
    meta: AdminWriteMeta,
  ): AsyncResult<RiskResolutionResult> {
    const current = this.db.riskSignals.get(resolved.id);
    if (current === undefined)
      return err(PlatformAdminErrors.RiskSignalNotFound({ signalId: resolved.id }));
    if (current.status !== 'open') {
      return err(PlatformAdminErrors.RiskSignalResolved({ signalId: resolved.id }));
    }
    const recorded = await this.db.recordAudited({
      meta,
      action: ADMIN_ACTIONS.riskSignalResolved,
      targetType: 'risk_signal',
      targetId: resolved.id,
      organizationId: resolved.organizationId,
      before: { status: current.status },
      after: {
        status: resolved.status,
        note: resolved.resolutionNote,
        block: blocks.map((b) => ({
          kind: b.kind,
          value: b.value,
          expiresAt: b.expiresAt?.toISOString() ?? null,
        })),
      },
    });
    if (!recorded.ok) return recorded;
    const entries: BlocklistEntry[] = blocks.map((b) => {
      // Same (kind, value) already blocked: keep the entry, extend it (a permanent block wins).
      const existing = [...this.db.blocklist.values()].find(
        (e) => e.kind === b.kind && e.value === b.value,
      );
      const expiresAt =
        existing === undefined
          ? b.expiresAt
          : existing.expiresAt === null || b.expiresAt === null
            ? null
            : new Date(Math.max(existing.expiresAt.getTime(), b.expiresAt.getTime()));
      const entry: BlocklistEntry = {
        id: existing?.id ?? this.db.deps.ids.next(),
        kind: b.kind,
        value: b.value,
        reason: existing?.reason ?? b.reason,
        addedBy: existing?.addedBy ?? meta.adminUserId,
        expiresAt,
        riskSignalId: existing?.riskSignalId ?? resolved.id,
        createdAt: existing?.createdAt ?? meta.at,
      };
      this.db.blocklist.set(entry.id, entry);
      return entry;
    });
    this.db.riskSignals.set(resolved.id, resolved);
    return ok({ signal: resolved, entries });
  }

  repointCustomers(
    organizationId: OrganizationId,
    survivor: CustomerId,
    merged: readonly CustomerId[],
  ): AsyncResult<number> {
    let moved = 0;
    for (const [id, s] of this.db.riskSignals) {
      if (
        s.organizationId === organizationId &&
        s.customerId !== null &&
        merged.includes(s.customerId)
      ) {
        this.db.riskSignals.set(id, { ...s, customerId: survivor });
        moved += 1;
      }
    }
    return Promise.resolve(ok(moved));
  }
}
