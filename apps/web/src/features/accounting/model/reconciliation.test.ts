import { describe, expect, it } from 'vitest';
import {
  applyLinePatch,
  INITIAL_MATCHING_STATE,
  ledgerBalanceAt,
  ledgerItems,
  matchCheck,
  matchingReducer,
  signedLineAmount,
  statementBalanceAt,
  suggestionsFor,
  summarize,
  visibleLines,
} from './reconciliation';
import { inr, ledgerEntry, statementLine } from '../shared/fixtures';

describe('reconciliation model', () => {
  it('signs statement lines and ledger entries the same way (money in is positive)', () => {
    expect(signedLineAmount(statementLine({ id: 'a', credit: inr('120000') }))).toBe('120000');
    expect(signedLineAmount(statementLine({ id: 'b', debit: inr('45000') }))).toBe('-45000');
    const items = ledgerItems(
      [
        ledgerEntry({ journalId: 'j1', debit: inr('120000') }),
        ledgerEntry({ journalId: 'j2', credit: inr('45000') }),
      ],
      [],
    );
    expect(items.map((item) => [item.journalId, item.amount])).toEqual([
      ['j1', '120000'],
      ['j2', '-45000'],
    ]);
  });

  it('nets a journal with two lines on the bank account and drops journals that net to zero', () => {
    const items = ledgerItems(
      [
        ledgerEntry({ journalId: 'j1', lineNo: 1, debit: inr('100000') }),
        ledgerEntry({ journalId: 'j1', lineNo: 2, credit: inr('2500') }),
        ledgerEntry({ journalId: 'j2', lineNo: 1, debit: inr('500') }),
        ledgerEntry({ journalId: 'j2', lineNo: 2, credit: inr('500') }),
      ],
      [],
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ journalId: 'j1', amount: '97500' });
  });

  it('marks journals already matched to a statement line', () => {
    const items = ledgerItems(
      [ledgerEntry({ journalId: 'j1', debit: inr('100') })],
      [statementLine({ id: 'l1', status: 'matched', matchedJournalId: 'j1' })],
    );
    expect(items[0]?.matchedLineId).toBe('l1');
  });

  it('suggests open journals of the same amount within ten days, closest date first', () => {
    const line = statementLine({ id: 'l1', txnDate: '2026-10-10', credit: inr('50000') });
    const items = ledgerItems(
      [
        ledgerEntry({ journalId: 'far', journalDate: '2026-09-01', debit: inr('50000') }),
        ledgerEntry({ journalId: 'near', journalDate: '2026-10-09', debit: inr('50000') }),
        ledgerEntry({ journalId: 'mid', journalDate: '2026-10-14', debit: inr('50000') }),
        ledgerEntry({ journalId: 'other-amount', journalDate: '2026-10-10', debit: inr('49999') }),
        ledgerEntry({ journalId: 'wrong-side', journalDate: '2026-10-10', credit: inr('50000') }),
      ],
      [],
    );
    expect(suggestionsFor(line, items).map((s) => [s.item.journalId, s.dayGap])).toEqual([
      ['near', 1],
      ['mid', 4],
    ]);
  });

  it('allows a match only for open items of equal amount, reporting the difference', () => {
    const line = statementLine({ id: 'l1', debit: inr('1000') });
    const [same, other] = ledgerItems(
      [
        ledgerEntry({ journalId: 'same', credit: inr('1000'), journalDate: '2026-10-06' }),
        ledgerEntry({ journalId: 'other', credit: inr('900'), journalDate: '2026-10-05' }),
      ],
      [],
    );
    expect(matchCheck(line, same ?? null)).toEqual({ canMatch: true, difference: '0' });
    expect(matchCheck(line, other ?? null)).toEqual({ canMatch: false, difference: '-100' });
    expect(matchCheck({ ...line, status: 'matched' }, same ?? null).canMatch).toBe(false);
    expect(matchCheck(null, same ?? null).canMatch).toBe(false);
  });

  it('keeps selection state consistent: a new line drops the chosen journal, a second click unselects', () => {
    let state = matchingReducer(INITIAL_MATCHING_STATE, { type: 'selectLine', lineId: 'l1' });
    state = matchingReducer(state, { type: 'selectJournal', journalId: 'j1' });
    expect(state).toMatchObject({ selectedLineId: 'l1', selectedJournalId: 'j1' });
    state = matchingReducer(state, { type: 'selectLine', lineId: 'l2' });
    expect(state).toMatchObject({ selectedLineId: 'l2', selectedJournalId: null });
    state = matchingReducer(state, { type: 'selectLine', lineId: 'l2' });
    expect(state.selectedLineId).toBeNull();
    state = matchingReducer(state, { type: 'setFilter', filter: 'all' });
    expect(state.filter).toBe('all');
  });

  it('applies optimistic patches and summarises what is left', () => {
    const lines = [
      statementLine({ id: 'l1', credit: inr('1000'), txnDate: '2026-10-01' }),
      statementLine({ id: 'l2', debit: inr('300'), txnDate: '2026-10-03' }),
      statementLine({ id: 'l3', debit: inr('50'), txnDate: '2026-10-02' }),
    ];
    const patched = applyLinePatch(
      applyLinePatch(lines, { lineId: 'l1', status: 'matched', journalId: 'j1' }),
      { lineId: 'l3', status: 'excluded' },
    );
    expect(summarize(patched)).toEqual({
      unmatchedCount: 1,
      unmatchedIn: '0',
      unmatchedOut: '300',
      matchedCount: 1,
      excludedCount: 1,
    });
    expect(visibleLines(patched, 'unmatched').map((line) => line.id)).toEqual(['l2']);
    expect(visibleLines(patched, 'all').map((line) => line.id)).toEqual(['l2', 'l3', 'l1']);
    const unmatchedAgain = applyLinePatch(patched, { lineId: 'l1', status: 'unmatched' });
    expect(unmatchedAgain.find((line) => line.id === 'l1')).toMatchObject({
      status: 'unmatched',
      matchedJournalId: null,
    });
  });

  it('reads the ledger and statement balances at a date', () => {
    const ledger = {
      openingBalance: inr('10000'),
      lines: [
        { entry: { journalDate: '2026-10-02' }, runningBalance: inr('15000') },
        { entry: { journalDate: '2026-10-08' }, runningBalance: inr('12000') },
      ],
    };
    expect(ledgerBalanceAt(ledger, '2026-10-01')).toBe('10000');
    expect(ledgerBalanceAt(ledger, '2026-10-05')).toBe('15000');
    expect(ledgerBalanceAt(ledger, '2026-10-31')).toBe('12000');
    const lines = [
      statementLine({ id: 'a', txnDate: '2026-10-02', balance: inr('15000') }),
      statementLine({ id: 'b', txnDate: '2026-10-09', balance: inr('11000') }),
      statementLine({ id: 'c', txnDate: '2026-10-10', balance: null }),
    ];
    expect(statementBalanceAt(lines, '2026-10-05')).toBe('15000');
    expect(statementBalanceAt(lines, '2026-10-31')).toBe('11000');
    expect(statementBalanceAt(lines, '2026-09-30')).toBeNull();
  });
});
