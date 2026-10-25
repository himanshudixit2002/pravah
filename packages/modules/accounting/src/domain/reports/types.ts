import { Money, type BranchId } from '@pravah/kernel';
import { type AccountType } from '../account';
import { type TaxType } from '../account-mapping';
import { type MonthKey } from '../budget';
import { type IsoDate } from '../dates';
import { type AccountId, type JournalId } from '../ids';
import { type PartyType } from '../journal-line';
import { type JournalStatus } from '../journal-status';

/** What the read model returns per account for a date range: balances before it and movement within it. */
export interface AccountBalanceRow {
  readonly accountId: AccountId;
  readonly openingDebit: Money;
  readonly openingCredit: Money;
  readonly debit: Money;
  readonly credit: Money;
}

export interface MonthlyMovementRow {
  readonly accountId: AccountId;
  readonly month: MonthKey;
  readonly debit: Money;
  readonly credit: Money;
}

/** One posted journal line with the journal header it belongs to: the drill-down unit of every report. */
export interface LedgerEntry {
  readonly journalId: JournalId;
  readonly journalNumber: string | null;
  readonly journalDate: IsoDate;
  readonly journalStatus: JournalStatus;
  readonly narration: string;
  readonly sourceType: string | null;
  readonly sourceId: string | null;
  readonly lineNo: number;
  readonly accountId: AccountId;
  readonly debit: Money;
  readonly credit: Money;
  readonly branchId: BranchId | null;
  readonly partyType: PartyType | null;
  readonly partyId: string | null;
  readonly taxType: TaxType | null;
  readonly taxRateBasisPoints: bigint | null;
  readonly lineNarration: string | null;
}

/** A control-account (AR / AP) line with its party, for aging and statements. */
export interface PartyEntry {
  readonly partyId: string;
  readonly journalId: JournalId;
  readonly journalNumber: string | null;
  readonly journalDate: IsoDate;
  readonly sourceType: string | null;
  readonly sourceId: string | null;
  readonly narration: string;
  readonly debit: Money;
  readonly credit: Money;
}

/** Minimal account facts the report builders need; `Account` satisfies it. */
export interface AccountRef {
  readonly id: AccountId;
  readonly code: string;
  readonly name: string;
  readonly type: AccountType;
  readonly groupKey: string;
  readonly systemKey: string | null;
  readonly isBank: boolean;
  readonly isCash: boolean;
}

export interface ReportLine {
  readonly accountId: AccountId;
  readonly code: string;
  readonly name: string;
  readonly amount: Money;
}

export interface ReportSection {
  readonly groupKey: string;
  readonly lines: readonly ReportLine[];
  readonly total: Money;
}

export function groupLines(
  lines: readonly (ReportLine & { readonly groupKey: string })[],
  currency: string,
): ReportSection[] {
  const groups = new Map<string, ReportLine[]>();
  for (const line of lines) {
    const list = groups.get(line.groupKey) ?? [];
    list.push({ accountId: line.accountId, code: line.code, name: line.name, amount: line.amount });
    groups.set(line.groupKey, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([groupKey, items]) => ({
      groupKey,
      lines: [...items].sort((a, b) => a.code.localeCompare(b.code)),
      total: Money.sum(
        items.map((l) => l.amount),
        currency,
      ),
    }));
}

/** Debit-minus-credit, or its negation for credit-normal accounts: the sign reports show. */
export function naturalBalance(type: AccountType, debit: Money, credit: Money): Money {
  const net = debit.subtract(credit);
  return type === 'asset' || type === 'expense' ? net : net.negate();
}
