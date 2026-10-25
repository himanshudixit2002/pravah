import { type SupabaseClient } from '@supabase/supabase-js';
import { ok, type AsyncResult, type OrganizationId, type UserId } from '@pravah/kernel';
import { z } from 'zod';
import { type IsoDate } from '../../domain/dates';
import { type FiscalYearId, type PeriodId } from '../../domain/ids';
import { Journal } from '../../domain/journal';
import { type AccountingPeriod, type FiscalYear } from '../../domain/period';
import { type CloseFiscalYearCommand, type PeriodRepository } from '../../domain/ports';
import { many, one, required } from './client';
import {
  FiscalYearRowSchema,
  JournalRowSchema,
  PeriodRowSchema,
  toFiscalYear,
  toJournalJson,
  toJournalProps,
  toPeriod,
} from './rows';

const EnsureResultSchema = z.object({ fiscal_year: FiscalYearRowSchema, period: PeriodRowSchema });
const CloseResultSchema = z.object({
  fiscal_year: FiscalYearRowSchema,
  closing_journal: JournalRowSchema.nullable(),
  next_fiscal_year: FiscalYearRowSchema,
});

export class SupabasePeriodRepository implements PeriodRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async findFiscalYear(
    organizationId: OrganizationId,
    id: FiscalYearId,
  ): AsyncResult<FiscalYear | null> {
    const row = await one(
      this.supabase
        .from('fiscal_years')
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      FiscalYearRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toFiscalYear(row.value));
  }

  async listFiscalYears(organizationId: OrganizationId): AsyncResult<readonly FiscalYear[]> {
    const rows = await many(
      this.supabase
        .from('fiscal_years')
        .select('*')
        .eq('organization_id', organizationId)
        .order('start_date'),
      FiscalYearRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(toFiscalYear));
  }

  async findPeriod(
    organizationId: OrganizationId,
    id: PeriodId,
  ): AsyncResult<AccountingPeriod | null> {
    const row = await one(
      this.supabase
        .from('accounting_periods')
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      PeriodRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toPeriod(row.value));
  }

  async listPeriods(
    organizationId: OrganizationId,
    fiscalYearId?: FiscalYearId,
  ): AsyncResult<readonly AccountingPeriod[]> {
    let query = this.supabase
      .from('accounting_periods')
      .select('*')
      .eq('organization_id', organizationId);
    if (fiscalYearId !== undefined) query = query.eq('fiscal_year_id', fiscalYearId);
    const rows = await many(query.order('start_date'), PeriodRowSchema);
    if (!rows.ok) return rows;
    return ok(rows.value.map(toPeriod));
  }

  async ensurePeriodFor(
    organizationId: OrganizationId,
    date: IsoDate,
    _fiscalYearStartMonth: number,
  ) {
    // The function reads the organisation's own fiscal start month; the argument is for the in-memory twin.
    const result = await required(
      this.supabase.rpc('acct_ensure_period', { p_org: organizationId, p_date: date }),
      EnsureResultSchema,
      'acct_ensure_period',
    );
    if (!result.ok) return result;
    return ok({
      fiscalYear: toFiscalYear(result.value.fiscal_year),
      period: toPeriod(result.value.period),
    });
  }

  async lock(period: AccountingPeriod, _by: UserId, _at: Date): AsyncResult<AccountingPeriod> {
    const row = await required(
      this.supabase.rpc('acct_lock_period', {
        p_period_id: period.id,
        p_expected_version: period.version,
      }),
      PeriodRowSchema,
      'acct_lock_period',
    );
    if (!row.ok) return row;
    return ok(toPeriod(row.value));
  }

  async unlock(period: AccountingPeriod, _by: UserId, _at: Date): AsyncResult<AccountingPeriod> {
    const row = await required(
      this.supabase.rpc('acct_unlock_period', {
        p_period_id: period.id,
        p_expected_version: period.version,
      }),
      PeriodRowSchema,
      'acct_unlock_period',
    );
    if (!row.ok) return row;
    return ok(toPeriod(row.value));
  }

  async closeFiscalYear(input: CloseFiscalYearCommand) {
    const result = await required(
      this.supabase.rpc('acct_close_fiscal_year', {
        p_fy_id: input.fiscalYear.id,
        p_journal:
          input.closingJournal === null
            ? null
            : toJournalJson(input.closingJournal, input.closingPeriodId),
      }),
      CloseResultSchema,
      'acct_close_fiscal_year',
    );
    if (!result.ok) return result;
    return ok({
      fiscalYear: toFiscalYear(result.value.fiscal_year),
      closingJournal:
        result.value.closing_journal === null
          ? null
          : Journal.rehydrate(toJournalProps(result.value.closing_journal)),
      nextFiscalYear: toFiscalYear(result.value.next_fiscal_year),
    });
  }
}
