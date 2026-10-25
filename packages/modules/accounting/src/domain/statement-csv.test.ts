import { describe, expect, it } from 'vitest';
import {
  parseStatementAmount,
  parseStatementCsv,
  parseStatementDate,
  splitCsvLine,
} from './statement-csv';

describe('statement CSV parsing', () => {
  it('parses Indian date spellings', () => {
    expect(parseStatementDate('2026-04-02')).toBe('2026-04-02');
    expect(parseStatementDate('02/04/2026')).toBe('2026-04-02');
    expect(parseStatementDate('02-04-26')).toBe('2026-04-02');
    expect(parseStatementDate('02-Apr-2026')).toBe('2026-04-02');
    expect(parseStatementDate('2 Apr 26')).toBe('2026-04-02');
    expect(parseStatementDate('02 Xyz 2026')).toBeNull();
    expect(parseStatementDate('31/02/2026')).toBeNull();
    expect(parseStatementDate('April')).toBeNull();
  });

  it('parses amounts with grouping, symbols, Dr/Cr suffixes and parentheses', () => {
    expect(parseStatementAmount('1,23,456.78', 'INR')?.amount).toBe(12345678n);
    expect(parseStatementAmount('₹1,000', 'INR')?.amount).toBe(100000n);
    expect(parseStatementAmount('500.00 Dr', 'INR')?.amount).toBe(50000n);
    expect(parseStatementAmount('(250)', 'INR')?.amount).toBe(-25000n);
    expect(parseStatementAmount('', 'INR')?.amount).toBe(0n);
    expect(parseStatementAmount('-', 'INR')?.amount).toBe(0n);
    expect(parseStatementAmount('abc', 'INR')).toBeNull();
    expect(parseStatementAmount('1.2.3', 'INR')).toBeNull();
  });

  it('splits quoted CSV cells', () => {
    expect(splitCsvLine('a,"b, c","d ""e""",f')).toEqual(['a', 'b, c', 'd "e"', 'f']);
  });

  it('parses a debit/credit statement with a BOM and CRLF', () => {
    const csv =
      '﻿Date,Narration,Withdrawal Amt,Deposit Amt,Closing Balance\r\n02/04/2026,UPI/Swiggy,"250.00",,"9,750.00"\r\n03/04/2026,NEFT Salary,,"50,000.00","59,750.00"\r\n\r\n';
    const rows = parseStatementCsv(csv);
    expect(rows.ok && rows.value).toHaveLength(2);
    if (!rows.ok) return;
    expect(rows.value[0]).toMatchObject({ txnDate: '2026-04-02', narration: 'UPI/Swiggy' });
    expect(rows.value[0]?.debit.amount).toBe(25000n);
    expect(rows.value[0]?.credit.amount).toBe(0n);
    expect(rows.value[0]?.balance?.amount).toBe(975000n);
    expect(rows.value[1]?.credit.amount).toBe(5000000n);
  });

  it('parses a signed amount column and tolerates a missing balance', () => {
    const csv =
      'Txn Date,Description,Amount\n2026-04-02,Card swipe,-120.50\n2026-04-03,Refund,120.50\n';
    const rows = parseStatementCsv(csv);
    expect(rows.ok && rows.value.map((r) => [r.debit.amount, r.credit.amount, r.balance])).toEqual([
      [12050n, 0n, null],
      [0n, 12050n, null],
    ]);
  });

  it('reports the failing line and column', () => {
    const fail = (csv: string) => {
      const r = parseStatementCsv(csv);
      return r.ok ? 'ok' : { code: r.error.code, ...r.error.details };
    };
    expect(fail('')).toMatchObject({ code: 'ACCT_STATEMENT_PARSE_FAILED', reason: 'empty file' });
    expect(fail('Foo,Bar\n1,2')).toMatchObject({ reason: 'date and narration columns required' });
    expect(fail('Date,Narration\n2026-04-02,x')).toMatchObject({
      reason: 'debit/credit or amount column required',
    });
    expect(fail('Date,Narration,Debit,Credit\nnot-a-date,x,1,')).toMatchObject({
      lineNo: 2,
      field: 'date',
    });
    expect(fail('Date,Narration,Debit,Credit\n2026-04-02,x,abc,')).toMatchObject({
      lineNo: 2,
      field: 'amount',
    });
    expect(fail('Date,Narration,Amount\n2026-04-02,x,abc')).toMatchObject({
      lineNo: 2,
      field: 'amount',
    });
    expect(fail('Date,Narration,Debit,Credit,Balance\n2026-04-02,x,1,,abc')).toMatchObject({
      lineNo: 2,
      field: 'balance',
    });
  });
});
