import { Money } from '@pravah/kernel';
import { type AccountType } from '../account';
import { type IsoDate } from '../dates';
import { type AccountId, type JournalId } from '../ids';
import { type LedgerEntry, type PartyEntry } from './types';

export interface LedgerLine {
  readonly entry: LedgerEntry;
  readonly runningBalance: Money;
}

export interface GeneralLedger {
  readonly accountId: AccountId;
  readonly from: IsoDate;
  readonly to: IsoDate;
  readonly openingBalance: Money;
  readonly lines: readonly LedgerLine[];
  readonly totalDebit: Money;
  readonly totalCredit: Money;
  readonly closingBalance: Money;
}

export function sortEntries<T extends { journalDate: IsoDate; journalId: string; lineNo?: number }>(
  entries: readonly T[],
): T[] {
  return [...entries].sort(
    (a, b) =>
      a.journalDate.localeCompare(b.journalDate) ||
      a.journalId.localeCompare(b.journalId) ||
      (a.lineNo ?? 0) - (b.lineNo ?? 0),
  );
}

/** Running balance in the account's natural sign (debit-normal accounts grow with debits). */
export function buildGeneralLedger(
  accountId: AccountId,
  type: AccountType,
  opening: { readonly debit: Money; readonly credit: Money },
  entries: readonly LedgerEntry[],
  range: { readonly from: IsoDate; readonly to: IsoDate },
  currency: string,
): GeneralLedger {
  const debitNormal = type === 'asset' || type === 'expense';
  const signed = (debit: Money, credit: Money) =>
    debitNormal ? debit.subtract(credit) : credit.subtract(debit);
  const openingBalance = signed(opening.debit, opening.credit);
  let running = openingBalance;
  let totalDebit = Money.zero(currency);
  let totalCredit = Money.zero(currency);
  const lines: LedgerLine[] = [];
  for (const entry of sortEntries(entries.filter((e) => e.accountId === accountId))) {
    running = running.add(signed(entry.debit, entry.credit));
    totalDebit = totalDebit.add(entry.debit);
    totalCredit = totalCredit.add(entry.credit);
    lines.push({ entry, runningBalance: running });
  }
  return {
    accountId,
    from: range.from,
    to: range.to,
    openingBalance,
    lines,
    totalDebit,
    totalCredit,
    closingBalance: running,
  };
}

export interface DayBookJournal {
  readonly journalId: JournalId;
  readonly journalNumber: string | null;
  readonly journalDate: IsoDate;
  readonly narration: string;
  readonly sourceType: string | null;
  readonly sourceId: string | null;
  readonly lines: readonly LedgerEntry[];
  readonly total: Money;
}

export interface DayBookDay {
  readonly date: IsoDate;
  readonly journals: readonly DayBookJournal[];
  readonly total: Money;
}

/** Every posted journal in the range, grouped by day, with its lines. */
export function buildDayBook(
  entries: readonly LedgerEntry[],
  currency: string,
): readonly DayBookDay[] {
  const byJournal = new Map<JournalId, LedgerEntry[]>();
  for (const entry of sortEntries(entries)) {
    const list = byJournal.get(entry.journalId) ?? [];
    list.push(entry);
    byJournal.set(entry.journalId, list);
  }
  const days = new Map<IsoDate, DayBookJournal[]>();
  for (const lines of byJournal.values()) {
    const head = lines[0];
    if (!head) continue;
    const journal: DayBookJournal = {
      journalId: head.journalId,
      journalNumber: head.journalNumber,
      journalDate: head.journalDate,
      narration: head.narration,
      sourceType: head.sourceType,
      sourceId: head.sourceId,
      lines,
      total: Money.sum(
        lines.map((l) => l.debit),
        currency,
      ),
    };
    const list = days.get(head.journalDate) ?? [];
    list.push(journal);
    days.set(head.journalDate, list);
  }
  return [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, journals]) => ({
      date,
      journals,
      total: Money.sum(
        journals.map((j) => j.total),
        currency,
      ),
    }));
}

export interface RegisterRow {
  readonly journalId: JournalId;
  readonly journalNumber: string | null;
  readonly journalDate: IsoDate;
  readonly sourceType: string | null;
  readonly sourceId: string | null;
  readonly partyId: string | null;
  readonly narration: string;
  /** Voided (reversed) documents stay listed for the audit trail but count in no total. */
  readonly isReversed: boolean;
  readonly taxable: Money;
  readonly tax: Money;
  readonly total: Money;
}

export interface Register {
  readonly rows: readonly RegisterRow[];
  readonly taxable: Money;
  readonly tax: Money;
  readonly total: Money;
}

/**
 * Sales register (control = AR, credit notes negative) or purchase register (control = AP). The
 * control line gives the document total and party; tax-account lines give the tax; the rest is
 * taxable. A reversed (voided) document is listed but left out of the totals.
 */
export function buildRegister(
  entries: readonly LedgerEntry[],
  controlAccountId: AccountId,
  taxAccountIds: ReadonlySet<AccountId>,
  side: 'receivable' | 'payable',
  currency: string,
): Register {
  const byJournal = new Map<JournalId, LedgerEntry[]>();
  for (const entry of sortEntries(entries)) {
    const list = byJournal.get(entry.journalId) ?? [];
    list.push(entry);
    byJournal.set(entry.journalId, list);
  }
  const rows: RegisterRow[] = [];
  for (const lines of byJournal.values()) {
    const control = lines.find((l) => l.accountId === controlAccountId);
    if (!control) continue;
    // Receivable documents debit AR; payable documents credit AP. Reversals / credit notes flip sign.
    const total =
      side === 'receivable'
        ? control.debit.subtract(control.credit)
        : control.credit.subtract(control.debit);
    let tax = Money.zero(currency);
    for (const line of lines) {
      if (!taxAccountIds.has(line.accountId)) continue;
      tax = tax.add(
        side === 'receivable' ? line.credit.subtract(line.debit) : line.debit.subtract(line.credit),
      );
    }
    rows.push({
      journalId: control.journalId,
      journalNumber: control.journalNumber,
      journalDate: control.journalDate,
      sourceType: control.sourceType,
      sourceId: control.sourceId,
      partyId: control.partyId,
      narration: control.narration,
      isReversed: control.journalStatus === 'reversed',
      taxable: total.subtract(tax),
      tax,
      total,
    });
  }
  const counted = rows.filter((r) => !r.isReversed);
  const sum = (pick: (r: RegisterRow) => Money) => Money.sum(counted.map(pick), currency);
  return {
    rows,
    taxable: sum((r) => r.taxable),
    tax: sum((r) => r.tax),
    total: sum((r) => r.total),
  };
}

export interface StatementLine {
  readonly entry: PartyEntry;
  readonly runningBalance: Money;
}

export interface PartyStatement {
  readonly partyId: string;
  readonly from: IsoDate;
  readonly to: IsoDate;
  readonly openingBalance: Money;
  readonly lines: readonly StatementLine[];
  readonly closingBalance: Money;
}

/** Customer statement: positive balance = owed to us. Vendor statement: positive = owed by us. */
export function buildPartyStatement(
  partyId: string,
  entries: readonly PartyEntry[],
  range: { readonly from: IsoDate; readonly to: IsoDate },
  debitNormal: boolean,
  currency: string,
): PartyStatement {
  const signed = (e: PartyEntry) =>
    debitNormal ? e.debit.subtract(e.credit) : e.credit.subtract(e.debit);
  let openingBalance = Money.zero(currency);
  const lines: StatementLine[] = [];
  let running = openingBalance;
  for (const entry of sortEntries(
    entries.filter((e) => e.partyId === partyId && e.journalDate <= range.to),
  )) {
    if (entry.journalDate < range.from) {
      openingBalance = openingBalance.add(signed(entry));
      running = openingBalance;
      continue;
    }
    running = running.add(signed(entry));
    lines.push({ entry, runningBalance: running });
  }
  return {
    partyId,
    from: range.from,
    to: range.to,
    openingBalance,
    lines,
    closingBalance: running,
  };
}
