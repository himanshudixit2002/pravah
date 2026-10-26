import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type Money,
  type OrganizationId,
} from '@pravah/kernel';
import { z } from 'zod';
import { type Budget } from '../../domain/budget';
import { type IsoDate } from '../../domain/dates';
import { type ExchangeRate } from '../../domain/exchange-rate';
import { type DepreciationEntry, type FixedAsset } from '../../domain/fixed-asset';
import {
  type AccountId,
  type BudgetId,
  type FiscalYearId,
  type FixedAssetId,
  type PeriodId,
  type RecurringJournalId,
} from '../../domain/ids';
import { Journal } from '../../domain/journal';
import {
  type BudgetRepository,
  type ExchangeRateRepository,
  type FixedAssetRepository,
  type PostJournalOptions,
  type RecurringJournalRepository,
} from '../../domain/ports';
import { type RecurringJournal } from '../../domain/recurring';
import {
  asClientLike,
  exactlyOne,
  many,
  one,
  required,
  type AccountingClient,
  type SupabaseClientLike,
} from './client';
import {
  BudgetRowSchema,
  DepreciationEntryRowSchema,
  ExchangeRateRowSchema,
  FixedAssetRowSchema,
  RecurringRowSchema,
  toBudget,
  toBudgetInsert,
  toDepreciationEntry,
  toExchangeRate,
  toFixedAsset,
  toFixedAssetJson,
  toJournalJson,
  toJournalProps,
  toRecurring,
  toRecurringInsert,
  traceOf,
  JournalRowSchema,
} from './rows';

const DepreciationResultSchema = z.object({
  entry: DepreciationEntryRowSchema,
  journal: JournalRowSchema,
});
const DisposeResultSchema = z.object({ asset: FixedAssetRowSchema, journal: JournalRowSchema });

export class SupabaseBudgetRepository implements BudgetRepository {
  private readonly supabase: SupabaseClientLike;

  constructor(client: AccountingClient) {
    this.supabase = asClientLike(client);
  }

  async find(
    organizationId: OrganizationId,
    fiscalYearId: FiscalYearId,
    accountId: AccountId,
    branchId: Budget['branchId'],
  ): AsyncResult<Budget | null> {
    let query = this.supabase
      .from('budgets')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('fiscal_year_id', fiscalYearId)
      .eq('account_id', accountId);
    query = branchId === null ? query.is('branch_id', null) : query.eq('branch_id', branchId);
    const row = await one(query.maybeSingle(), BudgetRowSchema);
    if (!row.ok) return row;
    return ok(row.value === null ? null : toBudget(row.value));
  }

  async findById(organizationId: OrganizationId, id: BudgetId): AsyncResult<Budget | null> {
    const row = await one(
      this.supabase
        .from('budgets')
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      BudgetRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toBudget(row.value));
  }

  async list(
    organizationId: OrganizationId,
    fiscalYearId: FiscalYearId,
  ): AsyncResult<readonly Budget[]> {
    const rows = await many(
      this.supabase
        .from('budgets')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('fiscal_year_id', fiscalYearId),
      BudgetRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(toBudget));
  }

  async upsert(budget: Budget): AsyncResult<Budget> {
    const existing = await this.findById(budget.organizationId, budget.id);
    if (!existing.ok) return existing;
    const insert = toBudgetInsert(budget);
    const row =
      existing.value === null
        ? await required(
            this.supabase.from('budgets').insert(insert).select('*').single(),
            BudgetRowSchema,
            'budgets insert',
          )
        : await exactlyOne(
            this.supabase
              .from('budgets')
              .update({ period_amounts: insert.period_amounts, currency: insert.currency })
              .eq('id', budget.id)
              .eq('organization_id', budget.organizationId)
              .eq('version', budget.version)
              .select('*')
              .maybeSingle(),
            BudgetRowSchema,
            { record: 'budget', expected: budget.version },
          );
    if (!row.ok) return row;
    return ok(toBudget(row.value));
  }
}

export class SupabaseFixedAssetRepository implements FixedAssetRepository {
  private readonly supabase: SupabaseClientLike;

  constructor(client: AccountingClient) {
    this.supabase = asClientLike(client);
  }

  async findById(organizationId: OrganizationId, id: FixedAssetId): AsyncResult<FixedAsset | null> {
    const row = await one(
      this.supabase
        .from('fixed_assets')
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      FixedAssetRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toFixedAsset(row.value));
  }

  async list(
    organizationId: OrganizationId,
    options: { readonly status?: FixedAsset['status'] | undefined } = {},
  ): AsyncResult<readonly FixedAsset[]> {
    let query = this.supabase
      .from('fixed_assets')
      .select('*')
      .eq('organization_id', organizationId);
    if (options.status !== undefined) query = query.eq('status', options.status);
    const rows = await many(query.order('purchase_date'), FixedAssetRowSchema);
    if (!rows.ok) return rows;
    return ok(rows.value.map(toFixedAsset));
  }

  async create(input: {
    asset: FixedAsset;
    acquisitionJournal: Journal | null;
    posting: PostJournalOptions | null;
  }): AsyncResult<FixedAsset> {
    const row = await required(
      this.supabase.rpc('acct_add_fixed_asset', {
        p_org: input.asset.organizationId,
        p_asset: toFixedAssetJson(input.asset),
        p_journal:
          input.acquisitionJournal === null || input.posting === null
            ? null
            : toJournalJson(input.acquisitionJournal, traceOf(input.posting)),
      }),
      FixedAssetRowSchema,
      'acct_add_fixed_asset',
    );
    if (!row.ok) return row;
    return ok(toFixedAsset(row.value));
  }

  async listDepreciationEntries(
    organizationId: OrganizationId,
    assetId: FixedAssetId,
  ): AsyncResult<readonly DepreciationEntry[]> {
    const rows = await many(
      this.supabase
        .from('depreciation_entries')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('asset_id', assetId)
        .order('period_start'),
      DepreciationEntryRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(toDepreciationEntry));
  }

  /** The function builds the depreciation lines from the asset and refuses more than cost - salvage. */
  async recordDepreciation(input: {
    asset: FixedAsset;
    periodId: PeriodId;
    amount: Money;
    journal: Journal;
    posting: PostJournalOptions;
  }): AsyncResult<{ entry: DepreciationEntry; journal: Journal }> {
    const j = input.journal.snapshot();
    const result = await required(
      this.supabase.rpc('acct_record_depreciation', {
        p_org: input.asset.organizationId,
        p_asset_id: input.asset.id,
        p_period_id: input.periodId,
        p_amount_minor: input.amount.amount.toString(),
        p_journal: {
          id: j.id,
          journalDate: j.journalDate,
          narration: j.narration,
          sourceId: j.sourceId,
          correlationId: input.posting.correlationId,
          causationId: input.posting.causationId,
        },
      }),
      DepreciationResultSchema,
      'acct_record_depreciation',
    );
    if (!result.ok) return result;
    return ok({
      entry: toDepreciationEntry(result.value.entry),
      journal: Journal.rehydrate(toJournalProps(result.value.journal)),
    });
  }

  /** Marks the asset disposed (optimistic on the version the caller loaded) and posts the journal. */
  async dispose(input: {
    asset: FixedAsset;
    journal: Journal;
    posting: PostJournalOptions;
  }): AsyncResult<{ asset: FixedAsset; journal: Journal }> {
    const result = await required(
      this.supabase.rpc('acct_dispose_fixed_asset', {
        p_org: input.asset.organizationId,
        p_asset_id: input.asset.id,
        p_expected_version: input.asset.version - 1,
        p_disposed_at: input.asset.disposedAt,
        p_disposal_value_minor:
          input.asset.disposalValue === null ? '0' : input.asset.disposalValue.amount.toString(),
        p_journal: toJournalJson(input.journal, traceOf(input.posting)),
      }),
      DisposeResultSchema,
      'acct_dispose_fixed_asset',
    );
    if (!result.ok) return result;
    return ok({
      asset: toFixedAsset(result.value.asset),
      journal: Journal.rehydrate(toJournalProps(result.value.journal)),
    });
  }
}

export class SupabaseRecurringJournalRepository implements RecurringJournalRepository {
  private readonly supabase: SupabaseClientLike;

  constructor(client: AccountingClient) {
    this.supabase = asClientLike(client);
  }

  private mapAll(rows: Parameters<typeof toRecurring>[0][]): RecurringJournal[] {
    return rows.map(toRecurring).filter((r): r is RecurringJournal => r !== null);
  }

  async findById(
    organizationId: OrganizationId,
    id: RecurringJournalId,
  ): AsyncResult<RecurringJournal | null> {
    const row = await one(
      this.supabase
        .from('recurring_journals')
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      RecurringRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toRecurring(row.value));
  }

  async list(organizationId: OrganizationId): AsyncResult<readonly RecurringJournal[]> {
    const rows = await many(
      this.supabase
        .from('recurring_journals')
        .select('*')
        .eq('organization_id', organizationId)
        .order('name'),
      RecurringRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(this.mapAll(rows.value));
  }

  async listDue(asOf: IsoDate): AsyncResult<readonly RecurringJournal[]> {
    const rows = await many(
      this.supabase
        .from('recurring_journals')
        .select('*')
        .eq('is_active', true)
        .lte('next_run_at', asOf)
        .order('next_run_at'),
      RecurringRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(this.mapAll(rows.value));
  }

  async create(recurring: RecurringJournal): AsyncResult<RecurringJournal> {
    const row = await required(
      this.supabase
        .from('recurring_journals')
        .insert(toRecurringInsert(recurring))
        .select('*')
        .single(),
      RecurringRowSchema,
      'recurring_journals insert',
    );
    if (!row.ok) return row;
    const mapped = toRecurring(row.value);
    return mapped === null
      ? err(CommonErrors.Unexpected({ message: 'stored schedule is invalid' }))
      : ok(mapped);
  }

  async save(recurring: RecurringJournal): AsyncResult<RecurringJournal> {
    const expected = recurring.version - 1;
    const { id: _id, organization_id: _org, ...patch } = toRecurringInsert(recurring);
    const row = await exactlyOne(
      this.supabase
        .from('recurring_journals')
        .update(patch)
        .eq('id', recurring.id)
        .eq('organization_id', recurring.organizationId)
        .eq('version', expected)
        .select('*')
        .maybeSingle(),
      RecurringRowSchema,
      { record: 'recurring_journal', expected },
    );
    if (!row.ok) return row;
    const mapped = toRecurring(row.value);
    return mapped === null
      ? err(CommonErrors.Unexpected({ message: 'stored schedule is invalid' }))
      : ok(mapped);
  }
}

/** TODO(later-multi-currency): the `exchange_rates` table exists; conversion is not wired yet. */
export class SupabaseExchangeRateRepository implements ExchangeRateRepository {
  private readonly supabase: SupabaseClientLike;

  constructor(client: AccountingClient) {
    this.supabase = asClientLike(client);
  }

  async latest(base: string, quote: string, asOf: IsoDate): AsyncResult<ExchangeRate | null> {
    const row = await one(
      this.supabase
        .from('exchange_rates')
        .select('*')
        .eq('base', base)
        .eq('quote', quote)
        .lte('as_of', asOf)
        .order('as_of', { ascending: false })
        .limit(1)
        .maybeSingle(),
      ExchangeRateRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toExchangeRate(row.value));
  }

  async save(rate: ExchangeRate): AsyncResult<ExchangeRate> {
    const row = await required(
      this.supabase
        .from('exchange_rates')
        .upsert(
          { base: rate.base, quote: rate.quote, rate: rate.rate, as_of: rate.asOf },
          { onConflict: 'base,quote,as_of' },
        )
        .select('*')
        .single(),
      ExchangeRateRowSchema,
      'exchange_rates upsert',
    );
    if (!row.ok) return row;
    return ok(toExchangeRate(row.value));
  }
}
