import { type SupabaseClient } from '@supabase/supabase-js';
import { Money, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import { DEFAULT_TIMEZONE } from '@pravah/kernel';
import { type IsoDate } from '../../domain/dates';
import { type PartyType } from '../../domain/journal-line';
import {
  type AccountingSettingsReader,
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
import { DEFAULT_ACCOUNTING_SETTINGS, type AccountingSettings } from '../../domain/settings';
import { many, one, required } from './client';
import {
  BalanceRowSchema,
  DateOnly,
  LedgerEntryRowSchema,
  MonthlyRowSchema,
  OrganizationSettingsRowSchema,
  PartyEntryRowSchema,
  toBalanceRow,
  toLedgerEntry,
  toMonthlyRow,
  toPartyEntry,
} from './rows';

/** Reads the organisation row once per call; reports are cheap enough that caching is not worth staleness. */
export class SupabaseAccountingSettingsReader implements AccountingSettingsReader {
  constructor(private readonly supabase: SupabaseClient) {}

  async get(organizationId: OrganizationId): AsyncResult<AccountingSettings> {
    const row = await required(
      this.supabase
        .from('organizations')
        .select('fiscal_year_start_month, currency, timezone, business_type, settings')
        .eq('id', organizationId)
        .maybeSingle(),
      OrganizationSettingsRowSchema,
      'organizations',
    );
    if (!row.ok) return row;
    const accounting = row.value.settings?.accounting ?? {};
    const pointValue = accounting.loyaltyPointValueMinor;
    return ok({
      fiscalYearStartMonth: row.value.fiscal_year_start_month,
      currency: row.value.currency,
      timeZone: row.value.timezone || DEFAULT_TIMEZONE,
      businessType: row.value.business_type,
      requireJournalApproval:
        accounting.requireJournalApproval ?? DEFAULT_ACCOUNTING_SETTINGS.requireJournalApproval,
      loyaltyPointValue:
        pointValue === undefined
          ? Money.zero(row.value.currency)
          : Money.of(BigInt(pointValue), row.value.currency),
    });
  }
}

const FirstDateSchema = z.object({ journal_date: DateOnly });

/** Every report input comes from SQL functions over `journal_lines` / `account_balances`. */
export class SupabaseReportReadModel implements ReportReadModel {
  constructor(
    private readonly supabase: SupabaseClient,
    private readonly settings: AccountingSettingsReader,
  ) {}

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
    const rows = await many(
      this.supabase.rpc('acct_ledger_entries', {
        p_org: organizationId,
        p_account: query.accountId ?? null,
        p_from: query.from,
        p_to: query.to,
        p_branch: query.branchId ?? null,
        p_party_type: query.partyType ?? null,
        p_party_id: query.partyId ?? null,
        p_source_types: query.sourceTypes ?? null,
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
