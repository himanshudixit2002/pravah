import { describe, expect, it } from 'vitest';
import { parseStatementCsv } from './statement-csv';

describe('statement CSV column mapping and row rules', () => {
  it('uses the header names the import wizard mapped', () => {
    const csv =
      'Value Dt,Remarks,Out,In,Bal\n03/04/2026,Electricity,1200.00,,3800.00\n04/04/2026,NEFT in,,500.00,4300.00';
    const parsed = parseStatementCsv(csv, 'INR', {
      date: 'Value Dt',
      narration: 'Remarks',
      debit: 'Out',
      credit: 'In',
      balance: 'Bal',
    });
    expect(
      parsed.ok &&
        parsed.value.map((r) => [r.txnDate, r.debit.amount, r.credit.amount, r.balance?.amount]),
    ).toEqual([
      ['2026-04-03', 120_000n, 0n, 380_000n],
      ['2026-04-04', 0n, 50_000n, 430_000n],
    ]);
  });

  it('reports a mapped column the file does not have', () => {
    const parsed = parseStatementCsv('Date,Narration,Debit\n2026-04-01,x,1', 'INR', {
      credit: 'Deposits',
    });
    expect(!parsed.ok && parsed.error).toMatchObject({
      code: 'ACCT_STATEMENT_PARSE_FAILED',
      details: { column: 'Deposits' },
    });
  });

  it('skips balance-only rows and refuses rows with money both ways', () => {
    const skipped = parseStatementCsv(
      'Date,Narration,Debit,Credit,Balance\n2026-04-01,Opening Balance,,,5000\n2026-04-02,Tea,20,,4980',
      'INR',
    );
    expect(skipped.ok && skipped.value.map((r) => r.narration)).toEqual(['Tea']);
    const both = parseStatementCsv('Date,Narration,Debit,Credit\n2026-04-02,Odd,20,10', 'INR');
    expect(!both.ok && both.error.details).toMatchObject({ lineNo: 2, field: 'sides' });
  });
});
