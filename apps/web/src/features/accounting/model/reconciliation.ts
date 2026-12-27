import { type LedgerEntryDto, type StatementLineDto } from '@pravah/accounting';
import { daysBetween } from '../shared/dates';
import { subtractMinor, sumMinor, toBigInt } from '../shared/money';

/**
 * The two-pane reconciliation screen: bank statement lines on one side, the bank account's ledger
 * entries on the other. A statement credit (money in) meets a ledger debit to the bank, so both
 * sides are compared as signed amounts: positive = money into the account.
 */

/** One journal's net movement on the bank's ledger account (a journal matches a line whole). */
export interface LedgerItem {
  readonly journalId: string;
  readonly journalNumber: string | null;
  readonly date: string;
  readonly narration: string;
  readonly sourceType: string | null;
  /** Debit minus credit on the bank account: positive = money in. */
  readonly amount: string;
  readonly matchedLineId: string | null;
}

export interface Suggestion {
  readonly item: LedgerItem;
  /** Whole days between the statement line and the journal. */
  readonly dayGap: number;
}

/** How far apart a statement line and a journal may be to be suggested as a match. */
export const SUGGESTION_WINDOW_DAYS = 10;

/** Statement debit = money out, credit = money in; signed so money in is positive. */
export function signedLineAmount(line: Pick<StatementLineDto, 'debit' | 'credit'>): string {
  return subtractMinor(line.credit.amount, line.debit.amount);
}

/** Ledger entries of the bank account grouped per journal, newest first. */
export function ledgerItems(
  entries: readonly Pick<
    LedgerEntryDto,
    'journalId' | 'journalNumber' | 'journalDate' | 'narration' | 'sourceType' | 'debit' | 'credit'
  >[],
  lines: readonly Pick<StatementLineDto, 'id' | 'status' | 'matchedJournalId'>[],
): LedgerItem[] {
  const matchedBy = new Map<string, string>();
  for (const line of lines) {
    if (line.status === 'matched' && line.matchedJournalId !== null) {
      matchedBy.set(line.matchedJournalId, line.id);
    }
  }
  const byJournal = new Map<string, { first: (typeof entries)[number]; amounts: string[] }>();
  for (const entry of entries) {
    const signed = subtractMinor(entry.debit.amount, entry.credit.amount);
    const group = byJournal.get(entry.journalId);
    if (group) group.amounts.push(signed);
    else byJournal.set(entry.journalId, { first: entry, amounts: [signed] });
  }
  return [...byJournal.values()]
    .map(({ first, amounts }) => ({
      journalId: first.journalId,
      journalNumber: first.journalNumber,
      date: first.journalDate,
      narration: first.narration,
      sourceType: first.sourceType,
      amount: sumMinor(amounts),
      matchedLineId: matchedBy.get(first.journalId) ?? null,
    }))
    .filter((item) => toBigInt(item.amount) !== 0n)
    .sort((a, b) => b.date.localeCompare(a.date) || a.journalId.localeCompare(b.journalId));
}

/**
 * Unmatched journals that could be this line: the same signed amount within the window, closest
 * date first. The first suggestion is the "best match" the screen highlights.
 */
export function suggestionsFor(
  line: Pick<StatementLineDto, 'txnDate' | 'debit' | 'credit'>,
  items: readonly LedgerItem[],
): Suggestion[] {
  const amount = toBigInt(signedLineAmount(line));
  return items
    .filter((item) => item.matchedLineId === null && toBigInt(item.amount) === amount)
    .map((item) => ({ item, dayGap: Math.abs(daysBetween(line.txnDate, item.date)) }))
    .filter((suggestion) => suggestion.dayGap <= SUGGESTION_WINDOW_DAYS)
    .sort((a, b) => a.dayGap - b.dayGap || b.item.date.localeCompare(a.item.date));
}

export type LineFilter = 'unmatched' | 'all';

export interface MatchingState {
  readonly selectedLineId: string | null;
  readonly selectedJournalId: string | null;
  readonly filter: LineFilter;
}

export type MatchingAction =
  | { readonly type: 'selectLine'; readonly lineId: string }
  | { readonly type: 'selectJournal'; readonly journalId: string }
  | { readonly type: 'setFilter'; readonly filter: LineFilter }
  | { readonly type: 'clear' };

export const INITIAL_MATCHING_STATE: MatchingState = {
  selectedLineId: null,
  selectedJournalId: null,
  filter: 'unmatched',
};

/** Selecting another line drops the journal chosen for the previous one. */
export function matchingReducer(state: MatchingState, action: MatchingAction): MatchingState {
  switch (action.type) {
    case 'selectLine':
      return state.selectedLineId === action.lineId
        ? { ...state, selectedLineId: null, selectedJournalId: null }
        : { ...state, selectedLineId: action.lineId, selectedJournalId: null };
    case 'selectJournal':
      return {
        ...state,
        selectedJournalId: state.selectedJournalId === action.journalId ? null : action.journalId,
      };
    case 'setFilter':
      return { ...state, filter: action.filter };
    case 'clear':
      return { ...state, selectedLineId: null, selectedJournalId: null };
  }
}

/** A line and a journal can be matched when both are open and move the same amount. */
export function matchCheck(
  line: Pick<StatementLineDto, 'status' | 'debit' | 'credit'> | null,
  item: LedgerItem | null,
): { readonly canMatch: boolean; readonly difference: string } {
  if (line === null || item === null) return { canMatch: false, difference: '0' };
  const difference = subtractMinor(signedLineAmount(line), item.amount);
  return {
    canMatch: line.status === 'unmatched' && item.matchedLineId === null && difference === '0',
    difference,
  };
}

/** A line status change applied before the server confirms it (useOptimistic). */
export type LinePatch =
  | { readonly lineId: string; readonly status: 'matched'; readonly journalId: string | null }
  | { readonly lineId: string; readonly status: 'excluded' | 'unmatched' };

export function applyLinePatch(
  lines: readonly StatementLineDto[],
  patch: LinePatch,
): StatementLineDto[] {
  return lines.map((line) => {
    if (line.id !== patch.lineId) return line;
    if (patch.status === 'matched') {
      return { ...line, status: 'matched', matchedJournalId: patch.journalId };
    }
    return { ...line, status: patch.status, matchedJournalId: null, matchedPaymentId: null };
  });
}

export interface ReconciliationSummary {
  readonly unmatchedCount: number;
  readonly unmatchedIn: string;
  readonly unmatchedOut: string;
  readonly matchedCount: number;
  readonly excludedCount: number;
}

export function summarize(lines: readonly StatementLineDto[]): ReconciliationSummary {
  const unmatched = lines.filter((line) => line.status === 'unmatched');
  return {
    unmatchedCount: unmatched.length,
    unmatchedIn: sumMinor(unmatched.map((line) => line.credit.amount)),
    unmatchedOut: sumMinor(unmatched.map((line) => line.debit.amount)),
    matchedCount: lines.filter((line) => line.status === 'matched').length,
    excludedCount: lines.filter((line) => line.status === 'excluded').length,
  };
}

/** Statement lines in screen order: newest first, filtered to the chosen status. */
export function visibleLines(lines: readonly StatementLineDto[], filter: LineFilter) {
  return lines
    .filter((line) => filter === 'all' || line.status === 'unmatched')
    .sort((a, b) => b.txnDate.localeCompare(a.txnDate) || a.id.localeCompare(b.id));
}

/**
 * The bank account's ledger balance at the end of a date, from the general ledger's opening
 * balance and running balances (what the database will compare the statement balance with).
 */
export function ledgerBalanceAt(
  ledger: {
    readonly openingBalance: { readonly amount: string };
    readonly lines: readonly {
      readonly entry: { readonly journalDate: string };
      readonly runningBalance: { readonly amount: string };
    }[];
  },
  date: string,
): string {
  let balance = ledger.openingBalance.amount;
  for (const line of ledger.lines) {
    if (line.entry.journalDate <= date) balance = line.runningBalance.amount;
  }
  return balance;
}

/** The statement's own closing balance on a date, when the file had a balance column. */
export function statementBalanceAt(
  lines: readonly Pick<StatementLineDto, 'txnDate' | 'balance' | 'id'>[],
  date: string,
): string | null {
  const candidates = lines
    .filter((line) => line.txnDate <= date && line.balance !== null)
    .sort((a, b) => a.txnDate.localeCompare(b.txnDate));
  return candidates.at(-1)?.balance?.amount ?? null;
}
