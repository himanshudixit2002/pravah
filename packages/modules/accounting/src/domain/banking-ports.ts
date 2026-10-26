import { type AsyncResult, type Money, type OrganizationId, type Result } from '@pravah/kernel';
import {
  type BankAccount,
  type BankStatementLine,
  type ParsedStatementRow,
  type Reconciliation,
  type StatementCategory,
  type StatementImport,
} from './bank';
import { type IsoDate } from './dates';
import {
  type AccountId,
  type BankAccountId,
  type FileId,
  type JournalId,
  type PaymentId,
  type StatementImportId,
  type StatementLineId,
} from './ids';
import { type Journal } from './journal';
import { type NewAccountRecord, type PostJournalOptions } from './ledger-ports';
import { type ReconciliationRule } from './reconciliation-rule';
import { type StatementColumnMapping } from './statement-csv';

export interface NewBankAccountRecord {
  readonly id: BankAccountId;
  readonly organizationId: OrganizationId;
  readonly accountId: AccountId;
  readonly name: string;
  readonly bankName: string | null;
  readonly accountNumberMasked: string | null;
  readonly ifsc: string | null;
  readonly upiId: string | null;
  readonly openingBalance: Money;
  readonly currency: string;
  readonly isPettyCash: boolean;
}

export interface BankAccountRepository {
  findById(organizationId: OrganizationId, id: BankAccountId): AsyncResult<BankAccount | null>;
  findByLedgerAccount(
    organizationId: OrganizationId,
    accountId: AccountId,
  ): AsyncResult<BankAccount | null>;
  list(organizationId: OrganizationId): AsyncResult<readonly BankAccount[]>;
  /** Creates the ledger account (when given), the bank account and posts the opening balance journal. */
  create(input: {
    readonly bankAccount: NewBankAccountRecord;
    readonly ledgerAccount: NewAccountRecord | null;
    readonly openingJournal: Journal | null;
    readonly posting: PostJournalOptions | null;
  }): AsyncResult<BankAccount>;
}

export interface StatementImportInput {
  readonly importId: StatementImportId;
  readonly organizationId: OrganizationId;
  readonly bankAccountId: BankAccountId;
  readonly fileId: FileId | null;
  readonly rows: readonly (ParsedStatementRow & { readonly fingerprint: string })[];
  readonly at: Date;
}

export const STATEMENT_MATCH_ACTIONS = [
  'match_journal',
  'match_payment',
  'categorize',
  'exclude',
  'unmatch',
] as const;
export type StatementMatchAction = (typeof STATEMENT_MATCH_ACTIONS)[number];

export interface MatchStatementLineCommand {
  readonly line: BankStatementLine;
  readonly action: StatementMatchAction;
  readonly journalId: JournalId | null;
  readonly paymentId: PaymentId | null;
  /** For `categorize`: the category and counterparty the line is booked against. */
  readonly category: StatementCategory | null;
  /** For `categorize`: the journal against the bank account; for `unmatch`: the reversal of it. */
  readonly journal: Journal | null;
  readonly posting: PostJournalOptions | null;
}

export interface StatementLineFilter {
  readonly status?: BankStatementLine['status'] | undefined;
  readonly from?: IsoDate | undefined;
  readonly to?: IsoDate | undefined;
}

export interface StatementRepository {
  import(input: StatementImportInput): AsyncResult<{
    readonly import: StatementImport;
    readonly lines: readonly BankStatementLine[];
  }>;
  findLine(
    organizationId: OrganizationId,
    id: StatementLineId,
  ): AsyncResult<BankStatementLine | null>;
  listLines(
    organizationId: OrganizationId,
    bankAccountId: BankAccountId,
    filter: StatementLineFilter,
  ): AsyncResult<readonly BankStatementLine[]>;
  /** Category suggestions from `AutoCategorize`; never changes the status. */
  setCategory(line: BankStatementLine, category: StatementCategory): AsyncResult<BankStatementLine>;
  /**
   * Applies a match action atomically: posts the categorisation journal, or reverses it on unmatch,
   * together with the line's new status.
   */
  match(input: MatchStatementLineCommand): AsyncResult<{
    readonly line: BankStatementLine;
    readonly journal: Journal | null;
  }>;
  listRules(organizationId: OrganizationId): AsyncResult<readonly ReconciliationRule[]>;
  saveRule(rule: ReconciliationRule): AsyncResult<ReconciliationRule>;
  createReconciliation(reconciliation: Reconciliation): AsyncResult<Reconciliation>;
  listReconciliations(
    organizationId: OrganizationId,
    bankAccountId: BankAccountId,
  ): AsyncResult<readonly Reconciliation[]>;
}

export type StatementFileFormat = 'csv' | 'xlsx';

/**
 * Turns an uploaded statement into rows. CSV is built; Excel plugs in behind the same port.
 * `columns` carries the header names the import wizard mapped (they override the aliases).
 */
export interface StatementParser {
  readonly formats: readonly StatementFileFormat[];
  parse(input: {
    readonly content: string;
    readonly format: StatementFileFormat;
    readonly currency: string;
    readonly columns?: StatementColumnMapping | undefined;
  }): Result<readonly ParsedStatementRow[]>;
}
