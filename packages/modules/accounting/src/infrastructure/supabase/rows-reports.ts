import { Money, type BranchId } from '@pravah/kernel';
import { z } from 'zod';
import { TAX_TYPES } from '../../domain/account-mapping';
import { type AccountId, type JournalId } from '../../domain/ids';
import { PARTY_TYPES } from '../../domain/journal-line';
import { JOURNAL_STATUSES } from '../../domain/journal-status';
import {
  type AccountBalanceRow,
  type LedgerEntry,
  type MonthlyMovementRow,
  type PartyEntry,
} from '../../domain/reports';
import { DateOnly, Minor, Uuid } from './rows-ledger';

export const BalanceRowSchema = z.object({
  account_id: Uuid,
  opening_debit_minor: Minor,
  opening_credit_minor: Minor,
  debit_minor: Minor,
  credit_minor: Minor,
});

export function toBalanceRow(
  row: z.output<typeof BalanceRowSchema>,
  currency: string,
): AccountBalanceRow {
  return {
    accountId: row.account_id as AccountId,
    openingDebit: Money.of(row.opening_debit_minor, currency),
    openingCredit: Money.of(row.opening_credit_minor, currency),
    debit: Money.of(row.debit_minor, currency),
    credit: Money.of(row.credit_minor, currency),
  };
}

export const MonthlyRowSchema = z.object({
  account_id: Uuid,
  month: z
    .string()
    .regex(/^\d{4}-\d{2}/)
    .transform((m) => m.slice(0, 7)),
  debit_minor: Minor,
  credit_minor: Minor,
});

export function toMonthlyRow(
  row: z.output<typeof MonthlyRowSchema>,
  currency: string,
): MonthlyMovementRow {
  return {
    accountId: row.account_id as AccountId,
    month: row.month,
    debit: Money.of(row.debit_minor, currency),
    credit: Money.of(row.credit_minor, currency),
  };
}

export const LedgerEntryRowSchema = z.object({
  journal_id: Uuid,
  journal_number: z.string().nullable(),
  journal_date: DateOnly,
  journal_status: z.enum(JOURNAL_STATUSES),
  narration: z.string(),
  source_type: z.string().nullable(),
  source_id: z.string().nullable(),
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
  line_narration: z.string().nullable(),
});

export function toLedgerEntry(row: z.output<typeof LedgerEntryRowSchema>): LedgerEntry {
  return {
    journalId: row.journal_id as JournalId,
    journalNumber: row.journal_number,
    journalDate: row.journal_date,
    journalStatus: row.journal_status,
    narration: row.narration,
    sourceType: row.source_type,
    sourceId: row.source_id,
    lineNo: row.line_no,
    accountId: row.account_id as AccountId,
    debit: Money.of(row.debit_minor, row.currency),
    credit: Money.of(row.credit_minor, row.currency),
    branchId: row.branch_id as BranchId | null,
    partyType: row.party_type,
    partyId: row.party_id,
    taxType: row.tax_type,
    taxRateBasisPoints: row.tax_rate_bp === null ? null : BigInt(row.tax_rate_bp),
    lineNarration: row.line_narration,
  };
}

export const PartyEntryRowSchema = z.object({
  party_id: z.string(),
  journal_id: Uuid,
  journal_number: z.string().nullable(),
  journal_date: DateOnly,
  source_type: z.string().nullable(),
  source_id: z.string().nullable(),
  narration: z.string(),
  debit_minor: Minor,
  credit_minor: Minor,
  currency: z.string(),
});

export function toPartyEntry(row: z.output<typeof PartyEntryRowSchema>): PartyEntry {
  return {
    partyId: row.party_id,
    journalId: row.journal_id as JournalId,
    journalNumber: row.journal_number,
    journalDate: row.journal_date,
    sourceType: row.source_type,
    sourceId: row.source_id,
    narration: row.narration,
    debit: Money.of(row.debit_minor, row.currency),
    credit: Money.of(row.credit_minor, row.currency),
  };
}

export const OrganizationSettingsRowSchema = z.object({
  fiscal_year_start_month: z.number().int().min(1).max(12),
  currency: z.string(),
  timezone: z.string(),
  business_type: z.string(),
  settings: z
    .object({
      accounting: z
        .object({
          requireJournalApproval: z.boolean().optional(),
          loyaltyPointValueMinor: z.union([z.number().int(), z.string().regex(/^\d+$/)]).optional(),
        })
        .partial()
        .optional(),
    })
    .passthrough()
    .nullable()
    .default({}),
});
