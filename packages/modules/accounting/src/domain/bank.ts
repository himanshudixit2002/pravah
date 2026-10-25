import { type Money, type OrganizationId } from '@pravah/kernel';
import { type IsoDate } from './dates';
import {
  type AccountId,
  type BankAccountId,
  type FileId,
  type JournalId,
  type PaymentId,
  type ReconciliationId,
  type StatementImportId,
  type StatementLineId,
} from './ids';
import { type PartyType } from './journal-line';

export interface BankAccount {
  readonly id: BankAccountId;
  readonly organizationId: OrganizationId;
  /** The ledger account this bank account posts to (an asset flagged `isBank` or `isCash`). */
  readonly accountId: AccountId;
  readonly name: string;
  readonly bankName: string | null;
  readonly accountNumberMasked: string | null;
  readonly ifsc: string | null;
  readonly upiId: string | null;
  readonly openingBalance: Money;
  readonly currency: string;
  readonly isPettyCash: boolean;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Keeps the last four digits only; the full number never reaches the ledger. */
export function maskAccountNumber(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/\s+/g, '');
  if (digits.length <= 4) return digits;
  return `${'X'.repeat(Math.min(digits.length - 4, 12))}${digits.slice(-4)}`;
}

export const STATEMENT_LINE_STATUSES = ['unmatched', 'matched', 'excluded'] as const;
export type StatementLineStatus = (typeof STATEMENT_LINE_STATUSES)[number];

export const STATEMENT_IMPORT_STATUSES = ['completed', 'failed'] as const;
export type StatementImportStatus = (typeof STATEMENT_IMPORT_STATUSES)[number];

/** A row as parsed from the statement file, before persistence. */
export interface ParsedStatementRow {
  readonly txnDate: IsoDate;
  readonly narration: string;
  readonly debit: Money;
  readonly credit: Money;
  readonly balance: Money | null;
}

export interface StatementImport {
  readonly id: StatementImportId;
  readonly organizationId: OrganizationId;
  readonly bankAccountId: BankAccountId;
  readonly fileId: FileId | null;
  readonly importedRows: number;
  readonly duplicateRows: number;
  readonly status: StatementImportStatus;
  readonly createdAt: Date;
}

/** The category (and counterparty) a line is, or will be, booked against. */
export interface StatementCategory {
  readonly accountId: AccountId | null;
  readonly partyType: PartyType | null;
  readonly partyId: string | null;
}

export interface BankStatementLine {
  readonly id: StatementLineId;
  readonly importId: StatementImportId;
  readonly bankAccountId: BankAccountId;
  readonly organizationId: OrganizationId;
  readonly txnDate: IsoDate;
  readonly narration: string;
  /** Money out of the account (withdrawal). */
  readonly debit: Money;
  /** Money into the account (deposit). */
  readonly credit: Money;
  readonly balance: Money | null;
  readonly status: StatementLineStatus;
  readonly matchedJournalId: JournalId | null;
  readonly matchedPaymentId: PaymentId | null;
  /** Suggested by `AutoCategorize` or chosen when categorising. */
  readonly categoryAccountId: AccountId | null;
  readonly partyType: PartyType | null;
  readonly partyId: string | null;
  /** Deterministic key per bank account so re-importing the same file is a no-op. */
  readonly fingerprint: string;
  readonly createdAt: Date;
}

/** Same algorithm as `app.acct_statement_fingerprint`: date|narration|debit|credit|balance, normalised. */
export function statementFingerprint(row: ParsedStatementRow): string {
  const narration = row.narration.trim().toLowerCase().replace(/\s+/g, ' ');
  const balance = row.balance === null ? '' : row.balance.amount.toString();
  return `${row.txnDate}|${narration}|${row.debit.amount.toString()}|${row.credit.amount.toString()}|${balance}`;
}

/**
 * Source id of the journal that categorises a statement line. It carries the journal id as well, so
 * that after an unmatch (which reverses the journal) the line can be categorised again.
 */
export function categorizationSourceId(lineId: StatementLineId, journalId: JournalId): string {
  return `${lineId}:${journalId}`;
}

export const RECONCILIATION_STATUSES = ['balanced', 'unbalanced'] as const;
export type ReconciliationStatus = (typeof RECONCILIATION_STATUSES)[number];

export interface Reconciliation {
  readonly id: ReconciliationId;
  readonly organizationId: OrganizationId;
  readonly bankAccountId: BankAccountId;
  readonly statementDate: IsoDate;
  readonly statementBalance: Money;
  readonly ledgerBalance: Money;
  readonly difference: Money;
  readonly status: ReconciliationStatus;
  readonly completedAt: Date | null;
  readonly createdAt: Date;
}

/** Closing-balance check: the ledger balance of the bank account as of the statement date vs the statement. */
export function reconciliationOutcome(
  statementBalance: Money,
  ledgerBalance: Money,
): { difference: Money; status: ReconciliationStatus } {
  const difference = statementBalance.subtract(ledgerBalance);
  return { difference, status: difference.isZero() ? 'balanced' : 'unbalanced' };
}
