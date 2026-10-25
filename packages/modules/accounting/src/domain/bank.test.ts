import { asId } from '@pravah/kernel';
import { money } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  categorizationSourceId,
  maskAccountNumber,
  reconciliationOutcome,
  statementFingerprint,
} from './bank';
import { isoDate } from './dates';

describe('bank accounts and statements', () => {
  it('masks account numbers to the last four digits', () => {
    expect(maskAccountNumber('1234 5678 9012')).toBe('XXXXXXXX9012');
    expect(maskAccountNumber('1234')).toBe('1234');
    expect(maskAccountNumber('')).toBeNull();
    expect(maskAccountNumber(null)).toBeNull();
    expect(maskAccountNumber('1'.repeat(30))).toBe(`${'X'.repeat(12)}1111`);
  });

  it('fingerprints rows deterministically regardless of narration spacing and case', () => {
    const base = {
      txnDate: isoDate('2026-04-02'),
      narration: 'UPI  Swiggy ',
      debit: money.inr(250),
      credit: money.zero(),
      balance: money.inr(1000),
    };
    expect(statementFingerprint(base)).toBe('2026-04-02|upi swiggy|25000|0|100000');
    expect(statementFingerprint({ ...base, narration: 'upi swiggy', balance: null })).toBe(
      '2026-04-02|upi swiggy|25000|0|',
    );
    // The SQL twin (`app.acct_statement_fingerprint`) is asserted on the same input in pgTAP.
    expect(
      statementFingerprint({
        txnDate: isoDate('2026-04-02'),
        narration: '  UPI/Swiggy  ORDER1 ',
        debit: money.inr(250),
        credit: money.zero(),
        balance: money.inr(49_750),
      }),
    ).toBe('2026-04-02|upi/swiggy order1|25000|0|4975000');
  });

  it('categorisation journals carry the line and their own id as the source', () => {
    const line = asId<'StatementLineId'>('00000000-0000-4000-8000-0000000000a1');
    const journal = asId<'JournalId'>('00000000-0000-4000-8000-0000000000b1');
    expect(categorizationSourceId(line, journal)).toBe(`${line}:${journal}`);
  });

  it('reconciliation compares statement and ledger balances', () => {
    expect(reconciliationOutcome(money.inr(1000), money.inr(1000))).toEqual({
      difference: money.zero(),
      status: 'balanced',
    });
    const off = reconciliationOutcome(money.inr(1000), money.inr(900));
    expect(off.status).toBe('unbalanced');
    expect(off.difference.equals(money.inr(100))).toBe(true);
  });
});
