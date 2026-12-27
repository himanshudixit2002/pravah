import {
  ok,
  pageFromRows,
  type AsyncResult,
  type OrganizationId,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import { z } from 'zod';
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
import { decodeKeyset, encodeKeyset } from '../keyset';
import { callRpc, type PaymentsDb } from './client';
import {
  LedgerRowSchema,
  MismatchRowSchema,
  RunRowSchema,
  SettlementRowSchema,
  toLedgerEntry,
  toMismatch,
  toRun,
  toSettlement,
} from './rows-records';

function minor(money: { amount: bigint } | null): string | null {
  return money === null ? null : money.amount.toString();
}

/** Reconciliation runs and mismatches (platform admins and the service role). */
export class SupabaseReconciliationReportRepository implements ReconciliationReportRepository {
  constructor(private readonly db: PaymentsDb) {}

  async save(
    run: ReconciliationRun,
    mismatches: readonly MismatchDraft[],
    _meta: CommandMeta,
  ): AsyncResult<ReconciliationRun> {
    const row = await callRpc(
      this.db,
      'payments_save_reconciliation',
      {
        p_run: {
          id: run.id,
          runDate: run.runDate,
          provider: run.provider,
          status: run.status,
          gatewayCount: run.gatewayCount,
          ledgerCount: run.ledgerCount,
          gatewayTotalMinor: run.gatewayTotal.amount.toString(),
          ledgerTotalMinor: run.ledgerTotal.amount.toString(),
          currency: run.gatewayTotal.currency.code,
          error: run.error,
          startedAt: run.startedAt.toISOString(),
          finishedAt: run.finishedAt?.toISOString() ?? null,
        },
        p_mismatches: mismatches.map((m) => ({
          kind: m.kind,
          organizationId: m.organizationId,
          gatewayPaymentId: m.gatewayPaymentId,
          paymentId: m.paymentId,
          gatewayAmountMinor: minor(m.gatewayAmount),
          ledgerAmountMinor: minor(m.ledgerAmount),
          details: m.details,
        })),
      },
      RunRowSchema,
    );
    return row.ok ? ok(toRun(row.value)) : row;
  }

  async listRuns(query: {
    readonly provider?: GatewayProvider | undefined;
    readonly page: PageRequest;
  }): AsyncResult<Page<ReconciliationRun>> {
    const cursor = decodeKeyset(query.page.cursor);
    const rows = await callRpc(
      this.db,
      'payments_list_runs',
      {
        p_provider: query.provider ?? null,
        p_before_date: cursor === null ? null : cursor.at.slice(0, 10),
        p_before_id: cursor?.id ?? null,
        p_limit: query.page.limit + 1,
      },
      z.array(RunRowSchema),
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value.map(toRun), query.page.limit, (r) =>
        encodeKeyset(new Date(`${r.runDate}T00:00:00.000Z`), r.id),
      ),
    );
  }

  async listMismatches(query: MismatchListQuery): AsyncResult<Page<ReconciliationMismatch>> {
    const cursor = decodeKeyset(query.page.cursor);
    const rows = await callRpc(
      this.db,
      'payments_list_mismatches',
      {
        p_run_id: query.runId ?? null,
        p_org: query.organizationId ?? null,
        p_kind: query.kind ?? null,
        p_before_at: cursor?.at ?? null,
        p_before_id: cursor?.id ?? null,
        p_limit: query.page.limit + 1,
      },
      z.array(MismatchRowSchema),
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value.map(toMismatch), query.page.limit, (m) =>
        encodeKeyset(m.createdAt, m.id),
      ),
    );
  }
}

/** Our captured payments for one reconciliation window, with the sales receipt check. */
export class SupabaseReconciliationLedgerSource implements ReconciliationLedgerSource {
  constructor(private readonly db: PaymentsDb) {}

  async entries(
    provider: GatewayProvider,
    window: DateWindow,
  ): AsyncResult<readonly LedgerEntry[]> {
    const rows = await callRpc(
      this.db,
      'payments_reconciliation_ledger',
      { p_provider: provider, p_from: window.from.toISOString(), p_to: window.to.toISOString() },
      z.array(LedgerRowSchema),
    );
    return rows.ok ? ok(rows.value.map(toLedgerEntry)) : rows;
  }
}

export class SupabaseSettlementRepository implements SettlementRepository {
  constructor(private readonly db: PaymentsDb) {}

  upsert(
    provider: GatewayProvider,
    organizationId: OrganizationId | null,
    settlements: readonly GatewaySettlement[],
    _meta: CommandMeta,
  ): AsyncResult<number> {
    return callRpc(
      this.db,
      'payments_upsert_settlements',
      {
        p_provider: provider,
        p_org: organizationId,
        p_settlements: settlements.map((s) => ({
          providerSettlementId: s.providerSettlementId,
          amountMinor: s.amount.amount.toString(),
          feesMinor: s.fees.amount.toString(),
          taxMinor: s.tax.amount.toString(),
          currency: s.amount.currency.code,
          status: s.status,
          utr: s.utr,
          settledAt: s.settledAt.toISOString(),
          gatewayPaymentIds: [...s.gatewayPaymentIds],
        })),
      },
      z.number().int().min(0),
    );
  }

  async list(query: {
    readonly organizationId: OrganizationId | null;
    readonly page: PageRequest;
  }): AsyncResult<Page<Settlement>> {
    const cursor = decodeKeyset(query.page.cursor);
    const rows = await callRpc(
      this.db,
      'payments_list_settlements',
      {
        p_org: query.organizationId,
        p_before_at: cursor?.at ?? null,
        p_before_id: cursor?.id ?? null,
        p_limit: query.page.limit + 1,
      },
      z.array(SettlementRowSchema),
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value.map(toSettlement), query.page.limit, (s) =>
        encodeKeyset(s.settledAt, s.id),
      ),
    );
  }
}
