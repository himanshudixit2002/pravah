import {
  ok,
  type AsyncResult,
  type OrganizationId,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import { type GatewayProvider } from '../../domain/constants';
import { type DateWindow, type GatewaySettlement } from '../../domain/gateway';
import {
  type CommandMeta,
  type MismatchListQuery,
  type ReconciliationLedgerSource,
  type ReconciliationReportRepository,
  type SettlementRepository,
} from '../../domain/ports';
import {
  type LedgerEntry,
  type MismatchDraft,
  type ReconciliationMismatch,
  type ReconciliationRun,
} from '../../domain/reconciliation';
import { type Settlement } from '../../domain/settlement';
import { pageNewestFirst } from '../keyset';
import { type InMemoryPaymentsStore } from './store';

/** In-memory `reconciliation_runs` + `reconciliation_mismatches` (one run per provider and day). */
export class InMemoryReconciliationReportRepository implements ReconciliationReportRepository {
  constructor(private readonly store: InMemoryPaymentsStore) {}

  save(
    run: ReconciliationRun,
    mismatches: readonly MismatchDraft[],
    _meta: CommandMeta,
  ): AsyncResult<ReconciliationRun> {
    const { store } = this;
    const existing = [...store.runs.values()].find(
      (r) => r.provider === run.provider && r.runDate === run.runDate,
    );
    const saved: ReconciliationRun = {
      ...run,
      id: existing?.id ?? run.id,
      mismatchCount: mismatches.length,
    };
    store.runs.set(saved.id, saved);
    const kept = store.mismatches.filter((m) => m.runId !== saved.id);
    store.mismatches.length = 0;
    const createdAt = store.clock.now();
    store.mismatches.push(
      ...kept,
      ...mismatches.map((m): ReconciliationMismatch => ({
        ...m,
        id: store.ids.next(),
        runId: saved.id,
        createdAt,
      })),
    );
    return Promise.resolve(ok(saved));
  }

  listRuns(query: {
    readonly provider?: GatewayProvider | undefined;
    readonly page: PageRequest;
  }): AsyncResult<Page<ReconciliationRun>> {
    const rows = [...this.store.runs.values()].filter(
      (r) => query.provider === undefined || r.provider === query.provider,
    );
    return Promise.resolve(
      ok(
        pageNewestFirst(rows, query.page, (r) => ({
          at: new Date(`${r.runDate}T00:00:00.000Z`),
          id: r.id,
        })),
      ),
    );
  }

  listMismatches(query: MismatchListQuery): AsyncResult<Page<ReconciliationMismatch>> {
    const rows = this.store.mismatches.filter(
      (m) =>
        (query.runId === undefined || m.runId === query.runId) &&
        (query.organizationId === undefined || m.organizationId === query.organizationId) &&
        (query.kind === undefined || m.kind === query.kind),
    );
    return Promise.resolve(
      ok(pageNewestFirst(rows, query.page, (m) => ({ at: m.createdAt, id: m.id }))),
    );
  }
}

/**
 * Our side of reconciliation: captured payments on the platform account (platform billing and Route
 * collections; connected accounts settle with the business directly) in the window.
 */
export class InMemoryReconciliationLedgerSource implements ReconciliationLedgerSource {
  constructor(private readonly store: InMemoryPaymentsStore) {}

  entries(provider: GatewayProvider, window: DateWindow): AsyncResult<readonly LedgerEntry[]> {
    const entries: LedgerEntry[] = [];
    for (const payment of this.store.payments.values()) {
      const p = payment.props;
      if (p.provider !== provider || p.collectionMode === 'connected') continue;
      if (p.capturedAt === null || p.gatewayPaymentId === null) continue;
      if (
        p.capturedAt.getTime() < window.from.getTime() ||
        p.capturedAt.getTime() >= window.to.getTime()
      )
        continue;
      const receipts = this.store.salesReceipts;
      entries.push({
        paymentId: p.id,
        organizationId: p.organizationId,
        gatewayPaymentId: p.gatewayPaymentId,
        amount: p.amount,
        flow: p.flow,
        referenceType: p.referenceType,
        capturedAt: p.capturedAt,
        recordedInSales: receipts === null ? null : receipts.has(p.gatewayPaymentId),
      });
    }
    return Promise.resolve(ok(entries));
  }
}

/** In-memory `settlements`, upserted by provider settlement id. */
export class InMemorySettlementRepository implements SettlementRepository {
  constructor(private readonly store: InMemoryPaymentsStore) {}

  upsert(
    provider: GatewayProvider,
    organizationId: OrganizationId | null,
    settlements: readonly GatewaySettlement[],
    _meta: CommandMeta,
  ): AsyncResult<number> {
    for (const s of settlements) {
      const key = `${provider}:${s.providerSettlementId}`;
      const existing = this.store.settlements.get(key);
      const settlement: Settlement = {
        id: existing?.id ?? this.store.ids.next(),
        organizationId,
        provider,
        providerSettlementId: s.providerSettlementId,
        amount: s.amount,
        fees: s.fees,
        tax: s.tax,
        status: s.status,
        utr: s.utr,
        settledAt: s.settledAt,
        gatewayPaymentIds: s.gatewayPaymentIds,
      };
      this.store.settlements.set(key, settlement);
    }
    return Promise.resolve(ok(settlements.length));
  }

  list(query: {
    readonly organizationId: OrganizationId | null;
    readonly page: PageRequest;
  }): AsyncResult<Page<Settlement>> {
    const rows = [...this.store.settlements.values()].filter(
      (s) => s.organizationId === query.organizationId,
    );
    return Promise.resolve(
      ok(pageNewestFirst(rows, query.page, (s) => ({ at: s.settledAt, id: s.id }))),
    );
  }
}
