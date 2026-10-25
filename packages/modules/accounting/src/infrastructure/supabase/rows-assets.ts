import { Money, type BranchId, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import { type Budget } from '../../domain/budget';
import { type ExchangeRate } from '../../domain/exchange-rate';
import {
  DEPRECIATION_METHODS,
  FIXED_ASSET_STATUSES,
  type DepreciationEntry,
  type FixedAsset,
} from '../../domain/fixed-asset';
import {
  type AccountId,
  type BudgetId,
  type DepreciationEntryId,
  type FiscalYearId,
  type FixedAssetId,
  type JournalId,
  type PeriodId,
  type RecurringJournalId,
} from '../../domain/ids';
import { type JournalLineInput } from '../../domain/journal-line';
import { TAX_TYPES } from '../../domain/account-mapping';
import { PARTY_TYPES } from '../../domain/journal-line';
import { parseSchedule, type RecurringJournal } from '../../domain/recurring';
import { DateOnly, Minor, NullableMinor, TimestampSchema, Uuid } from './rows-ledger';

export const BudgetRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  fiscal_year_id: Uuid,
  account_id: Uuid,
  branch_id: Uuid.nullable(),
  currency: z.string(),
  period_amounts: z.record(z.string(), z.union([z.number().int(), z.string().regex(/^-?\d+$/)])),
  version: z.number().int(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type BudgetRow = z.output<typeof BudgetRowSchema>;

export function toBudget(row: BudgetRow): Budget {
  return {
    id: row.id as BudgetId,
    organizationId: row.organization_id as OrganizationId,
    fiscalYearId: row.fiscal_year_id as FiscalYearId,
    accountId: row.account_id as AccountId,
    branchId: row.branch_id as BranchId | null,
    currency: row.currency,
    periodAmounts: new Map(
      Object.entries(row.period_amounts).map(([month, minor]) => [
        month,
        Money.of(BigInt(minor), row.currency),
      ]),
    ),
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toBudgetInsert(b: Budget) {
  return {
    id: b.id,
    organization_id: b.organizationId,
    fiscal_year_id: b.fiscalYearId,
    account_id: b.accountId,
    branch_id: b.branchId,
    currency: b.currency,
    period_amounts: Object.fromEntries(
      [...b.periodAmounts.entries()].map(([month, amount]) => [month, amount.amount.toString()]),
    ),
  };
}

export const FixedAssetRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  name: z.string(),
  asset_account_id: Uuid,
  depreciation_account_id: Uuid,
  accumulated_account_id: Uuid,
  cost_minor: Minor,
  salvage_minor: Minor,
  currency: z.string(),
  purchase_date: DateOnly,
  method: z.enum(DEPRECIATION_METHODS),
  life_years: z.number().int(),
  rate_bp: z.number().int().nullable(),
  status: z.enum(FIXED_ASSET_STATUSES),
  disposed_at: DateOnly.nullable(),
  disposal_value_minor: NullableMinor,
  version: z.number().int(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type FixedAssetRow = z.output<typeof FixedAssetRowSchema>;

export function toFixedAsset(row: FixedAssetRow): FixedAsset {
  return {
    id: row.id as FixedAssetId,
    organizationId: row.organization_id as OrganizationId,
    name: row.name,
    assetAccountId: row.asset_account_id as AccountId,
    depreciationAccountId: row.depreciation_account_id as AccountId,
    accumulatedAccountId: row.accumulated_account_id as AccountId,
    cost: Money.of(row.cost_minor, row.currency),
    salvage: Money.of(row.salvage_minor, row.currency),
    purchaseDate: row.purchase_date,
    method: row.method,
    lifeYears: row.life_years,
    rateBasisPoints: row.rate_bp === null ? null : BigInt(row.rate_bp),
    status: row.status,
    disposedAt: row.disposed_at,
    disposalValue:
      row.disposal_value_minor === null ? null : Money.of(row.disposal_value_minor, row.currency),
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toFixedAssetJson(a: FixedAsset) {
  return {
    id: a.id,
    name: a.name,
    assetAccountId: a.assetAccountId,
    depreciationAccountId: a.depreciationAccountId,
    accumulatedAccountId: a.accumulatedAccountId,
    costMinor: a.cost.amount.toString(),
    salvageMinor: a.salvage.amount.toString(),
    currency: a.cost.currency.code,
    purchaseDate: a.purchaseDate,
    method: a.method,
    lifeYears: a.lifeYears,
    rateBp: a.rateBasisPoints === null ? null : Number(a.rateBasisPoints),
  };
}

export function toFixedAssetUpdate(a: FixedAsset) {
  return {
    name: a.name,
    status: a.status,
    disposed_at: a.disposedAt,
    disposal_value_minor: a.disposalValue === null ? null : a.disposalValue.amount.toString(),
  };
}

export const DepreciationEntryRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  asset_id: Uuid,
  period_id: Uuid,
  period_start: DateOnly,
  amount_minor: Minor,
  currency: z.string(),
  journal_id: Uuid,
  created_at: TimestampSchema,
});
export type DepreciationEntryRow = z.output<typeof DepreciationEntryRowSchema>;

export function toDepreciationEntry(row: DepreciationEntryRow): DepreciationEntry {
  return {
    id: row.id as DepreciationEntryId,
    organizationId: row.organization_id as OrganizationId,
    assetId: row.asset_id as FixedAssetId,
    periodId: row.period_id as PeriodId,
    periodStart: row.period_start,
    amount: Money.of(row.amount_minor, row.currency),
    journalId: row.journal_id as JournalId,
    createdAt: row.created_at,
  };
}

const TemplateLineSchema = z.object({
  accountId: Uuid,
  debitMinor: z
    .string()
    .regex(/^-?\d+$/)
    .nullable(),
  creditMinor: z
    .string()
    .regex(/^-?\d+$/)
    .nullable(),
  branchId: Uuid.nullable().default(null),
  partyType: z.enum(PARTY_TYPES).nullable().default(null),
  partyId: z.string().nullable().default(null),
  taxType: z.enum(TAX_TYPES).nullable().default(null),
  taxRateBp: z.number().int().nullable().default(null),
  narration: z.string().nullable().default(null),
});

export const RecurringTemplateSchema = z.object({
  narration: z.string(),
  branchId: Uuid.nullable().default(null),
  currency: z.string(),
  lines: z.array(TemplateLineSchema),
});

export const RecurringRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  name: z.string(),
  template: RecurringTemplateSchema,
  schedule: z.string(),
  start_date: DateOnly,
  next_run_at: DateOnly,
  last_run_at: DateOnly.nullable(),
  is_active: z.boolean(),
  version: z.number().int(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type RecurringRow = z.output<typeof RecurringRowSchema>;

export function toRecurring(row: RecurringRow): RecurringJournal | null {
  const schedule = parseSchedule(row.schedule);
  if (!schedule.ok) return null;
  const lines: JournalLineInput[] = row.template.lines.map((l) => ({
    accountId: l.accountId as AccountId,
    debit: l.debitMinor === null ? null : Money.of(BigInt(l.debitMinor), row.template.currency),
    credit: l.creditMinor === null ? null : Money.of(BigInt(l.creditMinor), row.template.currency),
    branchId: l.branchId as BranchId | null,
    partyType: l.partyType,
    partyId: l.partyId,
    taxType: l.taxType,
    taxRateBasisPoints: l.taxRateBp === null ? null : BigInt(l.taxRateBp),
    narration: l.narration,
  }));
  return {
    id: row.id as RecurringJournalId,
    organizationId: row.organization_id as OrganizationId,
    name: row.name,
    template: {
      narration: row.template.narration,
      branchId: row.template.branchId as BranchId | null,
      currency: row.template.currency,
      lines,
    },
    schedule: schedule.value,
    startDate: row.start_date,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at,
    isActive: row.is_active,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toRecurringInsert(r: RecurringJournal) {
  return {
    id: r.id,
    organization_id: r.organizationId,
    name: r.name,
    template: {
      narration: r.template.narration,
      branchId: r.template.branchId,
      currency: r.template.currency,
      lines: r.template.lines.map((l) => ({
        accountId: l.accountId,
        debitMinor: l.debit ? l.debit.amount.toString() : null,
        creditMinor: l.credit ? l.credit.amount.toString() : null,
        branchId: l.branchId ?? null,
        partyType: l.partyType ?? null,
        partyId: l.partyId ?? null,
        taxType: l.taxType ?? null,
        taxRateBp: l.taxRateBasisPoints == null ? null : Number(l.taxRateBasisPoints),
        narration: l.narration ?? null,
      })),
    },
    schedule: `FREQ=${r.schedule.frequency};INTERVAL=${r.schedule.interval}${r.schedule.byMonthDay === null ? '' : `;BYMONTHDAY=${r.schedule.byMonthDay}`}`,
    start_date: r.startDate,
    next_run_at: r.nextRunAt,
    last_run_at: r.lastRunAt,
    is_active: r.isActive,
  };
}

export const ExchangeRateRowSchema = z.object({
  base: z.string(),
  quote: z.string(),
  rate: z.union([z.number(), z.string()]).transform(String),
  as_of: DateOnly,
});

export function toExchangeRate(row: z.output<typeof ExchangeRateRowSchema>): ExchangeRate {
  return { base: row.base, quote: row.quote, rate: row.rate, asOf: row.as_of };
}
