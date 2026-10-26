import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import { type IsoDate } from '../../domain/dates';
import { type FiscalYearId, type PeriodId } from '../../domain/ids';
import { Journal } from '../../domain/journal';
import { type AccountingPeriod, type FiscalYear } from '../../domain/period';
import {
  type CloseFiscalYearCommand,
  type PeriodChangeOptions,
  type PeriodRepository,
} from '../../domain/ports';
import {
  asClientLike,
  many,
  one,
  required,
  type AccountingClient,
  type SupabaseClientLike,
} from './client';
import {
  FiscalYearRowSchema,
  JournalRowSchema,
  PeriodRowSchema,
  toFiscalYear,
  toJournalProps,
  toPeriod,
} from './rows';

const EnsureResultSchema = z.object({ fiscal_year: FiscalYearRowSchema, period: PeriodRowSchema });
const CloseResultSchema = z.object({
  fiscal_year: FiscalYearRowSchema,
  closing_journal: JournalRowSchema.nullable(),
  next_fiscal_year: FiscalYearRowSchema,
});

/** Fiscal years and periods are written only by SQL functions (creation, lock, unlock, close). */
export class SupabasePeriodRepository implements PeriodRepository {
  private readonly supabase: SupabaseClientLike;

  constructor(client: AccountingClient) {
    this.supabase = asClientLike(client);
  }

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

  /** The function reads the organisation's own fiscal start month; the argument serves the in-memory twin. */
  async ensurePeriodFor(
    organizationId: OrganizationId,
    date: IsoDate,
    _fiscalYearStartMonth: number,
  ): AsyncResult<{ fiscalYear: FiscalYear; period: AccountingPeriod }> {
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

  lock(period: AccountingPeriod, options: PeriodChangeOptions): AsyncResult<AccountingPeriod> {
    return this.change('acct_lock_period', period, options);
  }

  unlock(period: AccountingPeriod, options: PeriodChangeOptions): AsyncResult<AccountingPeriod> {
    return this.change('acct_unlock_period', period, options);
  }

  /** The function stamps the caller and the time itself; `options` carries the correlation id. */
  private async change(
    fn: 'acct_lock_period' | 'acct_unlock_period',
    period: AccountingPeriod,
    options: PeriodChangeOptions,
  ): AsyncResult<AccountingPeriod> {
    const row = await required(
      this.supabase.rpc(fn, {
        p_period_id: period.id,
        p_expected_version: period.version,
        p_correlation_id: options.correlationId,
      }),
      PeriodRowSchema,
      fn,
    );
    if (!row.ok) return row;
    return ok(toPeriod(row.value));
  }

  /** The database builds the closing lines itself; the journal contributes its id and narration. */
  async closeFiscalYear(input: CloseFiscalYearCommand): AsyncResult<{
    fiscalYear: FiscalYear;
    closingJournal: Journal | null;
    nextFiscalYear: FiscalYear;
  }> {
    const closing = input.closingJournal?.snapshot() ?? null;
    const result = await required(
      this.supabase.rpc('acct_close_fiscal_year', {
        p_fy_id: input.fiscalYear.id,
        p_journal: closing === null ? null : { id: closing.id, narration: closing.narration },
        p_correlation_id: input.correlationId,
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
