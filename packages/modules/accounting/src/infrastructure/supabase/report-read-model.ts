import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import { type IsoDate } from '../../domain/dates';
import { type PartyType } from '../../domain/journal-line';
import {
  type AccountingSettingsRepository,
  type BalanceQuery,
  type LedgerEntryQuery,
  type ReportReadModel,
} from '../../domain/ports';
import {
  type AccountBalanceRow,
  type LedgerEntry,
  type MonthlyMovementRow,
  type PartyEntry,
} from '../../domain/reports';
import { asClientLike, many, one, type AccountingClient, type SupabaseClientLike } from './client';
import {
  BalanceRowSchema,
  DateOnly,
  LedgerEntryRowSchema,
  MonthlyRowSchema,
  PartyEntryRowSchema,
  toBalanceRow,
  toLedgerEntry,
  toMonthlyRow,
  toPartyEntry,
} from './rows';

const FirstDateSchema = z.object({ journal_date: DateOnly });

/**
 * Every report input comes from SQL functions over `account_balances` (whole periods) and
 * `journal_lines` (partial periods, drill-down); each checks `ledger.view` itself.
 */
export class SupabaseReportReadModel implements ReportReadModel {
  private readonly supabase: SupabaseClientLike;

  constructor(
    client: AccountingClient,
    private readonly settings: AccountingSettingsRepository,
  ) {
    this.supabase = asClientLike(client);
  }

  async accountBalances(
    organizationId: OrganizationId,
    query: BalanceQuery,
  ): AsyncResult<readonly AccountBalanceRow[]> {
    const settings = await this.settings.get(organizationId);
    if (!settings.ok) return settings;
    const rows = await many(
      this.supabase.rpc('acct_trial_balance', {
        p_org: organizationId,
        p_from: query.from,
        p_to: query.to,
        p_branch: query.branchId,
        p_include_closing: query.includeClosing,
      }),
      BalanceRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map((r) => toBalanceRow(r, settings.value.currency)));
  }

  async monthlyMovements(
    organizationId: OrganizationId,
    query: BalanceQuery,
  ): AsyncResult<readonly MonthlyMovementRow[]> {
    const settings = await this.settings.get(organizationId);
    if (!settings.ok) return settings;
    const rows = await many(
      this.supabase.rpc('acct_monthly_movements', {
        p_org: organizationId,
        p_from: query.from,
        p_to: query.to,
        p_branch: query.branchId,
        p_include_closing: query.includeClosing,
      }),
      MonthlyRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map((r) => toMonthlyRow(r, settings.value.currency)));
  }

  async ledgerEntries(
    organizationId: OrganizationId,
    query: LedgerEntryQuery,
  ): AsyncResult<readonly LedgerEntry[]> {
    const accounts = query.accountId !== undefined ? [query.accountId] : (query.accountIds ?? null);
    const rows = await many(
      this.supabase.rpc('acct_ledger_entries', {
        p_org: organizationId,
        p_from: query.from,
        p_to: query.to,
        p_accounts: accounts === null ? null : [...accounts],
        p_branch: query.branchId ?? null,
        p_party_type: query.partyType ?? null,
        p_party_id: query.partyId ?? null,
        p_source_types: query.sourceTypes === undefined ? null : [...query.sourceTypes],
        p_include_closing: query.includeClosing ?? false,
      }),
      LedgerEntryRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(toLedgerEntry));
  }

  async partyEntries(
    organizationId: OrganizationId,
    partyType: PartyType,
    asOf: IsoDate,
    partyId?: string,
  ): AsyncResult<readonly PartyEntry[]> {
    const rows = await many(
      this.supabase.rpc('acct_party_entries', {
        p_org: organizationId,
        p_party_type: partyType,
        p_as_of: asOf,
        p_party_id: partyId ?? null,
      }),
      PartyEntryRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(toPartyEntry));
  }

  async firstJournalDate(organizationId: OrganizationId): AsyncResult<IsoDate | null> {
    const row = await one(
      this.supabase
        .from('journals')
        .select('journal_date')
        .eq('organization_id', organizationId)
        .in('status', ['posted', 'reversed'])
        .order('journal_date')
        .limit(1)
        .maybeSingle(),
      FirstDateSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : row.value.journal_date);
  }
}
