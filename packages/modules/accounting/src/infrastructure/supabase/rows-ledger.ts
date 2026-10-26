import { Money, type BranchId, type OrganizationId, type UserId } from '@pravah/kernel';
import { z } from 'zod';
import { ACCOUNT_TYPES, NORMAL_BALANCES, type Account } from '../../domain/account';
import { TAX_TYPES } from '../../domain/account-mapping';
import { isoDate } from '../../domain/dates';
import {
  type AccountId,
  type FileId,
  type FiscalYearId,
  type JournalId,
  type PeriodId,
} from '../../domain/ids';
import { type Journal, type JournalProps } from '../../domain/journal';
import { PARTY_TYPES, type JournalLine } from '../../domain/journal-line';
import { JOURNAL_STATUSES } from '../../domain/journal-status';
import {
  FISCAL_YEAR_STATUSES,
  PERIOD_STATUSES,
  type AccountingPeriod,
  type FiscalYear,
} from '../../domain/period';
import { type NewAccountRecord, type PostJournalOptions } from '../../domain/ports';

/** Postgres timestamps arrive in several ISO spellings; parse leniently into a Date. */
export const TimestampSchema = z
  .string()
  .transform((s) => new Date(s))
  .refine((d) => !Number.isNaN(d.getTime()), 'invalid timestamp');
export const NullableTimestamp = TimestampSchema.nullable();
export const Uuid = z.uuid();
/** `bigint` columns arrive as numbers from PostgREST and as numbers or text from jsonb builders. */
export const Minor = z
  .union([z.number().int(), z.string().regex(/^-?\d+$/)])
  .transform((v) => BigInt(v));
export const NullableMinor = Minor.nullable();
export const DateOnly = z.string().transform((s) => isoDate(s.slice(0, 10)));

export const AccountRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  code: z.string(),
  name: z.string(),
  type: z.enum(ACCOUNT_TYPES),
  group_key: z.string(),
  parent_id: Uuid.nullable(),
  is_system: z.boolean(),
  system_key: z.string().nullable(),
  normal_balance: z.enum(NORMAL_BALANCES),
  is_bank: z.boolean(),
  is_cash: z.boolean(),
  currency: z.string(),
  is_active: z.boolean(),
  version: z.number().int(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type AccountRow = z.output<typeof AccountRowSchema>;

export function toAccount(row: AccountRow): Account {
  return {
    id: row.id as AccountId,
    organizationId: row.organization_id as OrganizationId,
    code: row.code,
    name: row.name,
    type: row.type,
    groupKey: row.group_key,
    parentId: row.parent_id as AccountId | null,
    isSystem: row.is_system,
    systemKey: row.system_key as Account['systemKey'],
    normalBalance: row.normal_balance,
    isBank: row.is_bank,
    isCash: row.is_cash,
    currency: row.currency,
    isActive: row.is_active,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toAccountInsert(record: NewAccountRecord) {
  return {
    id: record.id,
    organization_id: record.organizationId,
    code: record.code,
    name: record.name,
    type: record.type,
    group_key: record.groupKey,
    parent_id: record.parentId,
    is_system: record.isSystem,
    system_key: record.systemKey,
    normal_balance: record.normalBalance,
    is_bank: record.isBank,
    is_cash: record.isCash,
    currency: record.currency,
  };
}

export const JournalLineRowSchema = z.object({
  line_no: z.number().int(),
  account_id: Uuid,
  debit_minor: Minor,
  credit_minor: Minor,
  currency: z.string(),
  branch_id: Uuid.nullable(),
  party_type: z.enum(PARTY_TYPES).nullable(),
  party_id: z.string().nullable(),
  tax_type: z.enum(TAX_TYPES).nullable(),
  tax_rate_bp: z.number().int().nullable(),
  narration: z.string().nullable(),
});

export const JournalRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  number: z.string().nullable(),
  journal_date: DateOnly,
  period_id: Uuid.nullable(),
  status: z.enum(JOURNAL_STATUSES),
  source_type: z.string().nullable(),
  source_id: z.string().nullable(),
  narration: z.string(),
  branch_id: Uuid.nullable(),
  currency: z.string(),
  posted_at: NullableTimestamp,
  posted_by: Uuid.nullable(),
  reversed_by_journal_id: Uuid.nullable(),
  reverses_journal_id: Uuid.nullable(),
  attachment_file_ids: z.array(Uuid).nullable().default([]),
  created_by: Uuid.nullable(),
  version: z.number().int(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
  journal_lines: z.array(JournalLineRowSchema).default([]),
});
export type JournalRow = z.output<typeof JournalRowSchema>;

export function toJournalProps(row: JournalRow): JournalProps {
  const lines: JournalLine[] = [...row.journal_lines]
    .sort((a, b) => a.line_no - b.line_no)
    .map((l) => ({
      lineNo: l.line_no,
      accountId: l.account_id as AccountId,
      debit: Money.of(l.debit_minor, l.currency),
      credit: Money.of(l.credit_minor, l.currency),
      branchId: l.branch_id as BranchId | null,
      partyType: l.party_type,
      partyId: l.party_id,
      taxType: l.tax_type,
      taxRateBasisPoints: l.tax_rate_bp === null ? null : BigInt(l.tax_rate_bp),
      narration: l.narration,
    }));
  return {
    id: row.id as JournalId,
    organizationId: row.organization_id as OrganizationId,
    number: row.number,
    journalDate: row.journal_date,
    periodId: row.period_id as PeriodId | null,
    status: row.status,
    sourceType: row.source_type,
    sourceId: row.source_id,
    narration: row.narration,
    branchId: row.branch_id as BranchId | null,
    currency: row.currency,
    lines,
    postedAt: row.posted_at,
    postedBy: row.posted_by as UserId | null,
    reversedByJournalId: row.reversed_by_journal_id as JournalId | null,
    reversesJournalId: row.reverses_journal_id as JournalId | null,
    attachmentFileIds: (row.attachment_file_ids ?? []) as FileId[],
    createdBy: row.created_by as UserId | null,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Request metadata carried onto the `JournalPosted` envelope the SQL function appends. */
export interface JournalTrace {
  readonly periodId: PeriodId | null;
  readonly correlationId: string | null;
  readonly causationId: string | null;
}

/** The jsonb document `acct_post_journal` / `acct_save_draft_journal` accept. */
export function toJournalJson(
  journal: Journal,
  trace: JournalTrace = { periodId: null, correlationId: null, causationId: null },
) {
  const p = journal.snapshot();
  return {
    id: p.id,
    journalDate: p.journalDate,
    narration: p.narration,
    sourceType: p.sourceType,
    sourceId: p.sourceId,
    branchId: p.branchId,
    currency: p.currency,
    attachmentFileIds: [...p.attachmentFileIds],
    status: p.status,
    version: p.version,
    periodId: trace.periodId,
    correlationId: trace.correlationId,
    causationId: trace.causationId,
    lines: p.lines.map((l) => ({
      accountId: l.accountId,
      debitMinor: l.debit.amount.toString(),
      creditMinor: l.credit.amount.toString(),
      branchId: l.branchId,
      partyType: l.partyType,
      partyId: l.partyId,
      taxType: l.taxType,
      taxRateBp: l.taxRateBasisPoints === null ? null : Number(l.taxRateBasisPoints),
      narration: l.narration,
    })),
  };
}

export const FiscalYearRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  label: z.string(),
  start_date: DateOnly,
  end_date: DateOnly,
  status: z.enum(FISCAL_YEAR_STATUSES),
  closed_at: NullableTimestamp,
  closing_journal_id: Uuid.nullable(),
  version: z.number().int(),
});
export type FiscalYearRow = z.output<typeof FiscalYearRowSchema>;

export function toFiscalYear(row: FiscalYearRow): FiscalYear {
  return {
    id: row.id as FiscalYearId,
    organizationId: row.organization_id as OrganizationId,
    label: row.label,
    startDate: row.start_date,
    endDate: row.end_date,
    status: row.status,
    closedAt: row.closed_at,
    closingJournalId: row.closing_journal_id as JournalId | null,
    version: row.version,
  };
}

export const PeriodRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  fiscal_year_id: Uuid,
  start_date: DateOnly,
  end_date: DateOnly,
  status: z.enum(PERIOD_STATUSES),
  locked_by: Uuid.nullable(),
  locked_at: NullableTimestamp,
  version: z.number().int(),
});
export type PeriodRow = z.output<typeof PeriodRowSchema>;

export function toPeriod(row: PeriodRow): AccountingPeriod {
  return {
    id: row.id as PeriodId,
    organizationId: row.organization_id as OrganizationId,
    fiscalYearId: row.fiscal_year_id as FiscalYearId,
    startDate: row.start_date,
    endDate: row.end_date,
    status: row.status,
    lockedBy: row.locked_by as UserId | null,
    lockedAt: row.locked_at,
    version: row.version,
  };
}

/** Trace of a posting (period, correlation, causation) for `toJournalJson`. */
export function traceOf(options: PostJournalOptions | null): JournalTrace {
  return options === null
    ? { periodId: null, correlationId: null, causationId: null }
    : {
        periodId: options.periodId,
        correlationId: options.correlationId,
        causationId: options.causationId,
      };
}
