import { Money, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import {
  RECONCILIATION_STATUSES,
  STATEMENT_IMPORT_STATUSES,
  STATEMENT_LINE_STATUSES,
  type BankAccount,
  type BankStatementLine,
  type Reconciliation,
  type StatementImport,
} from '../../domain/bank';
import {
  type AccountId,
  type BankAccountId,
  type FileId,
  type JournalId,
  type PaymentId,
  type ReconciliationId,
  type ReconciliationRuleId,
  type StatementImportId,
  type StatementLineId,
} from '../../domain/ids';
import { PARTY_TYPES } from '../../domain/journal-line';
import { type NewBankAccountRecord, type StatementImportInput } from '../../domain/ports';
import {
  RULE_DIRECTIONS,
  RULE_MATCH_TYPES,
  type ReconciliationRule,
} from '../../domain/reconciliation-rule';
import {
  DateOnly,
  Minor,
  NullableMinor,
  NullableTimestamp,
  TimestampSchema,
  Uuid,
} from './rows-ledger';

export const BankAccountRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  account_id: Uuid,
  name: z.string(),
  bank_name: z.string().nullable(),
  account_number_masked: z.string().nullable(),
  ifsc: z.string().nullable(),
  upi_id: z.string().nullable(),
  opening_balance_minor: Minor,
  currency: z.string(),
  is_petty_cash: z.boolean(),
  version: z.number().int(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type BankAccountRow = z.output<typeof BankAccountRowSchema>;

export function toBankAccount(row: BankAccountRow): BankAccount {
  return {
    id: row.id as BankAccountId,
    organizationId: row.organization_id as OrganizationId,
    accountId: row.account_id as AccountId,
    name: row.name,
    bankName: row.bank_name,
    accountNumberMasked: row.account_number_masked,
    ifsc: row.ifsc,
    upiId: row.upi_id,
    openingBalance: Money.of(row.opening_balance_minor, row.currency),
    currency: row.currency,
    isPettyCash: row.is_petty_cash,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toBankAccountJson(record: NewBankAccountRecord) {
  return {
    id: record.id,
    accountId: record.accountId,
    name: record.name,
    bankName: record.bankName,
    accountNumberMasked: record.accountNumberMasked,
    ifsc: record.ifsc,
    upiId: record.upiId,
    openingBalanceMinor: record.openingBalance.amount.toString(),
    currency: record.currency,
    isPettyCash: record.isPettyCash,
  };
}

export const StatementImportRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  bank_account_id: Uuid,
  file_id: Uuid.nullable(),
  imported_rows: z.number().int(),
  duplicate_rows: z.number().int(),
  status: z.enum(STATEMENT_IMPORT_STATUSES),
  created_at: TimestampSchema,
});
export type StatementImportRow = z.output<typeof StatementImportRowSchema>;

export function toStatementImport(row: StatementImportRow): StatementImport {
  return {
    id: row.id as StatementImportId,
    organizationId: row.organization_id as OrganizationId,
    bankAccountId: row.bank_account_id as BankAccountId,
    fileId: row.file_id as FileId | null,
    importedRows: row.imported_rows,
    duplicateRows: row.duplicate_rows,
    status: row.status,
    createdAt: row.created_at,
  };
}

export const StatementLineRowSchema = z.object({
  id: Uuid,
  import_id: Uuid,
  bank_account_id: Uuid,
  organization_id: Uuid,
  txn_date: DateOnly,
  narration: z.string(),
  debit_minor: Minor,
  credit_minor: Minor,
  balance_minor: NullableMinor,
  currency: z.string(),
  status: z.enum(STATEMENT_LINE_STATUSES),
  matched_journal_id: Uuid.nullable(),
  matched_payment_id: Uuid.nullable(),
  category_account_id: Uuid.nullable(),
  party_type: z.enum(PARTY_TYPES).nullable(),
  party_id: z.string().nullable(),
  fingerprint: z.string(),
  created_at: TimestampSchema,
});
export type StatementLineRow = z.output<typeof StatementLineRowSchema>;

export function toStatementLine(row: StatementLineRow): BankStatementLine {
  return {
    id: row.id as StatementLineId,
    importId: row.import_id as StatementImportId,
    bankAccountId: row.bank_account_id as BankAccountId,
    organizationId: row.organization_id as OrganizationId,
    txnDate: row.txn_date,
    narration: row.narration,
    debit: Money.of(row.debit_minor, row.currency),
    credit: Money.of(row.credit_minor, row.currency),
    balance: row.balance_minor === null ? null : Money.of(row.balance_minor, row.currency),
    status: row.status,
    matchedJournalId: row.matched_journal_id as JournalId | null,
    matchedPaymentId: row.matched_payment_id as PaymentId | null,
    categoryAccountId: row.category_account_id as AccountId | null,
    partyType: row.party_type,
    partyId: row.party_id,
    fingerprint: row.fingerprint,
    createdAt: row.created_at,
  };
}

export function toStatementRowsJson(rows: StatementImportInput['rows']) {
  return rows.map((r) => ({
    txnDate: r.txnDate,
    narration: r.narration,
    debitMinor: r.debit.amount.toString(),
    creditMinor: r.credit.amount.toString(),
    balanceMinor: r.balance === null ? null : r.balance.amount.toString(),
    currency: r.debit.currency.code,
    fingerprint: r.fingerprint,
  }));
}

export const RuleRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  bank_account_id: Uuid.nullable(),
  pattern: z.string(),
  match_type: z.enum(RULE_MATCH_TYPES),
  amount_minor: NullableMinor,
  amount_tolerance_minor: Minor,
  currency: z.string(),
  direction: z.enum(RULE_DIRECTIONS).nullable(),
  account_id: Uuid,
  party_type: z.enum(PARTY_TYPES).nullable(),
  party_id: z.string().nullable(),
  priority: z.number().int(),
  is_active: z.boolean(),
  version: z.number().int(),
});
export type RuleRow = z.output<typeof RuleRowSchema>;

export function toRule(row: RuleRow): ReconciliationRule {
  return {
    id: row.id as ReconciliationRuleId,
    organizationId: row.organization_id as OrganizationId,
    bankAccountId: row.bank_account_id as BankAccountId | null,
    pattern: row.pattern,
    matchType: row.match_type,
    amount: row.amount_minor === null ? null : Money.of(row.amount_minor, row.currency),
    amountTolerance: Money.of(row.amount_tolerance_minor, row.currency),
    direction: row.direction,
    accountId: row.account_id as AccountId,
    partyType: row.party_type,
    partyId: row.party_id,
    priority: row.priority,
    isActive: row.is_active,
    version: row.version,
  };
}

export function toRuleInsert(rule: ReconciliationRule) {
  return {
    id: rule.id,
    organization_id: rule.organizationId,
    bank_account_id: rule.bankAccountId,
    pattern: rule.pattern,
    match_type: rule.matchType,
    amount_minor: rule.amount === null ? null : rule.amount.amount.toString(),
    amount_tolerance_minor: rule.amountTolerance.amount.toString(),
    currency: rule.amountTolerance.currency.code,
    direction: rule.direction,
    account_id: rule.accountId,
    party_type: rule.partyType,
    party_id: rule.partyId,
    priority: rule.priority,
    is_active: rule.isActive,
  };
}

export const ReconciliationRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  bank_account_id: Uuid,
  statement_date: DateOnly,
  statement_balance_minor: Minor,
  ledger_balance_minor: Minor,
  difference_minor: Minor,
  currency: z.string(),
  status: z.enum(RECONCILIATION_STATUSES),
  completed_at: NullableTimestamp,
  created_at: TimestampSchema,
});
export type ReconciliationRow = z.output<typeof ReconciliationRowSchema>;

export function toReconciliation(row: ReconciliationRow): Reconciliation {
  return {
    id: row.id as ReconciliationId,
    organizationId: row.organization_id as OrganizationId,
    bankAccountId: row.bank_account_id as BankAccountId,
    statementDate: row.statement_date,
    statementBalance: Money.of(row.statement_balance_minor, row.currency),
    ledgerBalance: Money.of(row.ledger_balance_minor, row.currency),
    difference: Money.of(row.difference_minor, row.currency),
    status: row.status,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  };
}
