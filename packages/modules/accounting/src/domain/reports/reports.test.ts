import { Money, SequentialIdGenerator, asId } from '@pravah/kernel';
import { WELL_KNOWN, money } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { type Account } from '../account';
import { accountFromRecord, chartTemplate, instantiateTemplate } from '../chart-templates';
import { isoDate } from '../dates';
import { type AccountId, type JournalId } from '../ids';
import { buildBudgetVsActual, buildExpensesByCategory, comparePeriods } from './analysis';
import { agingBucket, computeAging } from './aging';
import { buildBalanceSheet } from './balance-sheet';
import { buildCashFlow } from './cash-flow';
import {
  buildDayBook,
  buildGeneralLedger,
  buildPartyStatement,
  buildRegister,
} from './general-ledger';
import { buildProfitAndLoss } from './profit-and-loss';
import { buildTaxSummary } from './tax-summary';
import { buildTrialBalance, netSides } from './trial-balance';
import {
  groupLines,
  naturalBalance,
  type AccountBalanceRow,
  type LedgerEntry,
  type PartyEntry,
} from './types';

function chart(): Account[] {
  const template = chartTemplate('retail');
  if (!template.ok) throw new Error('template');
  const ids = new SequentialIdGenerator();
  return instantiateTemplate(template.value, WELL_KNOWN.organizationA, () => ids.next()).map((r) =>
    accountFromRecord(r, new Date('2026-04-01T00:00:00Z')),
  );
}
const accounts = chart();
const key = (k: string): Account => {
  const found = accounts.find((a) => a.systemKey === k);
  if (!found) throw new Error(k);
  return found;
};
const row = (
  accountId: AccountId,
  debit: number,
  credit: number,
  od = 0,
  oc = 0,
): AccountBalanceRow => ({
  accountId,
  openingDebit: money.inr(od),
  openingCredit: money.inr(oc),
  debit: money.inr(debit),
  credit: money.inr(credit),
});

/**
 * A month of trading: opening bank 1,00,000 funded by capital; sales 10,000 + 1,800 GST on credit;
 * receipt 5,000; COGS 4,000; rent 2,000 paid; depreciation 500; machine bought 20,000 by bank.
 */
const balances: AccountBalanceRow[] = [
  row(key('bank').id, 5_000, 22_000, 100_000, 0),
  row(key('ar').id, 11_800, 5_000),
  row(key('sales').id, 0, 10_000),
  row(key('gst_output_cgst').id, 0, 900),
  row(key('gst_output_sgst').id, 0, 900),
  row(key('cogs').id, 4_000, 0),
  row(key('inventory').id, 0, 4_000, 30_000, 0),
  row(key('expense_rent').id, 2_000, 0),
  row(key('depreciation_expense').id, 500, 0),
  row(key('accumulated_depreciation').id, 0, 500),
  row(key('fixed_assets').id, 20_000, 0),
  row(accounts.find((a) => a.code === '3000')?.id ?? key('bank').id, 0, 0, 0, 130_000),
];

describe('trial balance', () => {
  it('nets sides, totals every column and balances', () => {
    const tb = buildTrialBalance(accounts, balances, 'INR');
    expect(tb.isBalanced).toBe(true);
    expect(tb.rows.map((r) => r.code)).toEqual([
      '1100',
      '1200',
      '1300',
      '1500',
      '1510',
      '2100',
      '2110',
      '3000',
      '4000',
      '5000',
      '5110',
      '5200',
    ]);
    const bank = tb.rows.find((r) => r.code === '1100');
    expect(bank?.openingDebit.equals(money.inr(100_000))).toBe(true);
    expect(bank?.closingDebit.equals(money.inr(83_000))).toBe(true);
    expect(tb.totals.closingDebit.equals(tb.totals.closingCredit)).toBe(true);
    expect(buildTrialBalance(accounts, balances, 'INR', { includeZero: true }).rows.length).toBe(
      accounts.length,
    );
    expect(netSides(money.inr(10), money.inr(25))).toEqual({
      debit: money.zero(),
      credit: money.inr(15),
    });
  });

  it('detects a corrupt ledger', () => {
    const tb = buildTrialBalance(accounts, [row(key('bank').id, 10, 0)], 'INR');
    expect(tb.isBalanced).toBe(false);
  });
});

describe('profit and loss, balance sheet, cash flow', () => {
  it('P&L nets income against expenses by group', () => {
    const pl = buildProfitAndLoss(accounts, balances, 'INR');
    expect(pl.totalIncome.equals(money.inr(10_000))).toBe(true);
    expect(pl.totalExpenses.equals(money.inr(6_500))).toBe(true);
    expect(pl.netProfit.equals(money.inr(3_500))).toBe(true);
    expect(pl.expenses.map((s) => s.groupKey)).toEqual(['cogs', 'operating_expenses']);
    expect(pl.expenses[1]?.lines.map((l) => l.code)).toEqual(['5110', '5200']);
  });

  it('balance sheet balances with current earnings under equity', () => {
    const bs = buildBalanceSheet(accounts, balances, 'INR');
    expect(bs.isBalanced).toBe(true);
    expect(bs.currentEarnings.equals(money.inr(3_500))).toBe(true);
    expect(bs.totalAssets.equals(money.inr(135_300))).toBe(true);
    expect(bs.totalLiabilities.equals(money.inr(1_800))).toBe(true);
    expect(bs.totalEquity.equals(money.inr(133_500))).toBe(true);
    const fixed = bs.assets.find((s) => s.groupKey === 'fixed_assets');
    expect(fixed?.total.equals(money.inr(19_500))).toBe(true);
  });

  it('cash flow (indirect) reconciles with the bank movement', () => {
    const cf = buildCashFlow(accounts, balances, 'INR');
    expect(cf.netProfit.equals(money.inr(3_500))).toBe(true);
    expect(cf.depreciation.equals(money.inr(500))).toBe(true);
    // receivables grew 6,800 (outflow), inventory fell 4,000 (inflow), GST payable grew 1,800 (inflow)
    expect(cf.workingCapital.total.equals(money.inr(-1_000))).toBe(true);
    expect(cf.operating.equals(money.inr(3_000))).toBe(true);
    expect(cf.investing.total.equals(money.inr(-20_000))).toBe(true);
    expect(cf.financing.total.isZero()).toBe(true);
    expect(cf.netChange.equals(money.inr(-17_000))).toBe(true);
    expect(cf.openingCash.equals(money.inr(100_000))).toBe(true);
    expect(cf.closingCash.equals(money.inr(83_000))).toBe(true);
    expect(cf.reconciles).toBe(true);
    const loanId = accounts.find((a) => a.code === '2300')?.id ?? key('ap').id;
    const withLoanRows = balances.map((b) =>
      b.accountId === key('bank').id ? row(key('bank').id, 12_000, 22_000, 100_000, 0) : b,
    );
    const withLoan = buildCashFlow(accounts, [...withLoanRows, row(loanId, 0, 7_000)], 'INR');
    expect(withLoan.financing.total.equals(money.inr(7_000))).toBe(true);
    expect(withLoan.reconciles).toBe(true);
  });

  it('helpers: natural balances and grouping', () => {
    expect(naturalBalance('asset', money.inr(10), money.inr(4)).equals(money.inr(6))).toBe(true);
    expect(naturalBalance('income', money.inr(4), money.inr(10)).equals(money.inr(6))).toBe(true);
    expect(groupLines([], 'INR')).toEqual([]);
  });
});

const ids = new SequentialIdGenerator();
function entry(
  patch: Omit<Partial<LedgerEntry>, 'journalDate'> & { accountId: AccountId; journalDate: string },
): LedgerEntry {
  return {
    journalId: ids.next<'JournalId'>(),
    journalNumber: 'JV/2026-27/0001',
    journalStatus: 'posted',
    narration: 'n',
    sourceType: null,
    sourceId: null,
    lineNo: 1,
    debit: money.zero(),
    credit: money.zero(),
    branchId: null,
    partyType: null,
    partyId: null,
    taxType: null,
    taxRateBasisPoints: null,
    lineNarration: null,
    ...patch,
    journalDate: isoDate(patch.journalDate),
  };
}

describe('general ledger, day book and registers', () => {
  const bank = key('bank').id;
  const sales = key('sales').id;
  const ar = key('ar').id;
  const cgst = key('gst_output_cgst').id;
  const j1 = asId<'JournalId'>('00000000-0000-4000-8000-0000000000j1') as JournalId;
  const j2 = asId<'JournalId'>('00000000-0000-4000-8000-0000000000j2') as JournalId;
  const entries: LedgerEntry[] = [
    entry({
      journalId: j2,
      accountId: bank,
      journalDate: '2026-04-05',
      debit: money.inr(500),
      narration: 'receipt',
    }),
    entry({
      journalId: j2,
      accountId: ar,
      journalDate: '2026-04-05',
      lineNo: 2,
      credit: money.inr(500),
      partyType: 'customer',
      partyId: 'c1',
    }),
    entry({
      journalId: j1,
      accountId: ar,
      journalDate: '2026-04-02',
      debit: money.inr(1_180),
      partyType: 'customer',
      partyId: 'c1',
      sourceType: 'invoice',
      sourceId: 'inv1',
    }),
    entry({
      journalId: j1,
      accountId: sales,
      journalDate: '2026-04-02',
      lineNo: 2,
      credit: money.inr(1_000),
    }),
    entry({
      journalId: j1,
      accountId: cgst,
      journalDate: '2026-04-02',
      lineNo: 3,
      credit: money.inr(180),
      taxType: 'CGST',
    }),
  ];

  it('runs a balance in the natural sign', () => {
    const gl = buildGeneralLedger(
      ar,
      'asset',
      { debit: money.inr(100), credit: money.zero() },
      entries,
      { from: isoDate('2026-04-01'), to: isoDate('2026-04-30') },
      'INR',
    );
    expect(gl.openingBalance.equals(money.inr(100))).toBe(true);
    expect(gl.lines.map((l) => l.runningBalance.amount)).toEqual([128_000n, 78_000n]);
    expect(gl.totalDebit.equals(money.inr(1_180))).toBe(true);
    expect(gl.totalCredit.equals(money.inr(500))).toBe(true);
    expect(gl.closingBalance.equals(money.inr(780))).toBe(true);
    const salesLedger = buildGeneralLedger(
      sales,
      'income',
      { debit: money.zero(), credit: money.zero() },
      entries,
      { from: isoDate('2026-04-01'), to: isoDate('2026-04-30') },
      'INR',
    );
    expect(salesLedger.closingBalance.equals(money.inr(1_000))).toBe(true);
  });

  it('groups the day book by date and journal', () => {
    const days = buildDayBook(entries, 'INR');
    expect(days.map((d) => d.date)).toEqual(['2026-04-02', '2026-04-05']);
    expect(days[0]?.journals[0]?.lines).toHaveLength(3);
    expect(days[0]?.total.equals(money.inr(1_180))).toBe(true);
    expect(days[1]?.journals[0]?.narration).toBe('receipt');
    expect(buildDayBook([], 'INR')).toEqual([]);
  });

  it('builds the sales register from control and tax lines', () => {
    const register = buildRegister(entries, ar, new Set([cgst]), 'receivable', 'INR');
    expect(register.rows).toHaveLength(2);
    const invoice = register.rows.find((r) => r.sourceId === 'inv1');
    expect(invoice?.total.equals(money.inr(1_180))).toBe(true);
    expect(invoice?.tax.equals(money.inr(180))).toBe(true);
    expect(invoice?.taxable.equals(money.inr(1_000))).toBe(true);
    expect(register.total.equals(money.inr(680))).toBe(true);
    const payable = buildRegister(entries, ar, new Set([cgst]), 'payable', 'INR');
    expect(payable.total.equals(money.inr(-680))).toBe(true);
    expect(buildRegister(entries, sales, new Set(), 'receivable', 'INR').rows).toHaveLength(1);
  });
});

describe('tax summary', () => {
  it('splits output and input tax by type and rate and nets the payable', () => {
    const cgst = key('gst_output_cgst').id;
    const sgst = key('gst_output_sgst').id;
    const igst = key('gst_output_igst').id;
    const input = key('gst_input').id;
    const sales = key('sales').id;
    const accounts = { output: new Set([cgst, sgst, igst]), input: new Set([input]) };
    const j = asId<'JournalId'>('00000000-0000-4000-8000-0000000000f1') as JournalId;
    const entries: LedgerEntry[] = [
      entry({
        journalId: j,
        accountId: cgst,
        journalDate: '2026-04-02',
        credit: money.inr(90),
        taxType: 'CGST',
        taxRateBasisPoints: 900n,
      }),
      entry({
        journalId: j,
        accountId: sgst,
        journalDate: '2026-04-02',
        credit: money.inr(90),
        taxType: 'SGST',
        taxRateBasisPoints: 900n,
      }),
      entry({
        journalId: j,
        accountId: igst,
        journalDate: '2026-04-03',
        credit: money.inr(36),
        taxType: 'IGST',
        taxRateBasisPoints: 1800n,
      }),
      entry({
        journalId: j,
        accountId: cgst,
        journalDate: '2026-04-04',
        debit: money.inr(9),
        taxType: 'CGST',
        taxRateBasisPoints: 900n,
      }),
      entry({
        journalId: j,
        accountId: cgst,
        journalDate: '2026-04-05',
        credit: money.inr(25),
        taxType: 'CGST',
        taxRateBasisPoints: 250n,
      }),
      entry({
        journalId: j,
        accountId: input,
        journalDate: '2026-04-06',
        debit: money.inr(54),
        taxType: 'CGST',
        taxRateBasisPoints: 900n,
      }),
      entry({ journalId: j, accountId: input, journalDate: '2026-04-06', debit: money.inr(10) }),
      entry({
        journalId: j,
        accountId: sales,
        journalDate: '2026-04-02',
        credit: money.inr(1_000),
      }),
    ];
    const summary = buildTaxSummary(entries, accounts, 'INR');
    expect(
      summary.rows.map((r) => [
        r.direction,
        r.taxType,
        r.rateBasisPoints,
        r.amount.toMajorString(),
      ]),
    ).toEqual([
      ['output', 'CGST', 250n, '25.00'],
      ['output', 'CGST', 900n, '81.00'],
      ['output', 'SGST', 900n, '90.00'],
      ['output', 'IGST', 1800n, '36.00'],
      ['input', 'CGST', 900n, '54.00'],
      ['input', null, null, '10.00'],
    ]);
    expect(summary.output.equals(money.inr(232))).toBe(true);
    expect(summary.input.equals(money.inr(64))).toBe(true);
    expect(summary.netPayable.equals(money.inr(168))).toBe(true);
    const empty = buildTaxSummary([], accounts, 'INR');
    expect(empty.rows).toEqual([]);
    expect(empty.netPayable.isZero()).toBe(true);
  });
});

describe('aging and party statements', () => {
  const j = (n: number) =>
    asId<'JournalId'>(
      `00000000-0000-4000-8000-0000000000${n.toString().padStart(2, '0')}`,
    ) as JournalId;
  const party = (
    patch: Omit<Partial<PartyEntry>, 'journalDate'> & { journalDate: string; partyId: string },
  ): PartyEntry => ({
    journalId: ids.next<'JournalId'>(),
    journalNumber: null,
    sourceType: 'invoice',
    sourceId: null,
    narration: 'n',
    debit: money.zero(),
    credit: money.zero(),
    ...patch,
    journalDate: isoDate(patch.journalDate),
  });
  const entries: PartyEntry[] = [
    party({ journalId: j(1), partyId: 'c1', journalDate: '2026-01-01', debit: money.inr(1_000) }),
    party({ journalId: j(2), partyId: 'c1', journalDate: '2026-03-01', debit: money.inr(2_000) }),
    party({
      journalId: j(3),
      partyId: 'c1',
      journalDate: '2026-03-15',
      credit: money.inr(1_500),
      sourceType: 'invoice_payment',
    }),
    party({ journalId: j(4), partyId: 'c1', journalDate: '2026-04-20', debit: money.inr(300) }),
    party({ journalId: j(5), partyId: 'c2', journalDate: '2026-02-20', debit: money.inr(700) }),
    party({ journalId: j(6), partyId: 'c3', journalDate: '2026-04-01', credit: money.inr(50) }),
    party({ journalId: j(7), partyId: 'c4', journalDate: '2026-06-01', debit: money.inr(999) }),
  ];

  it('buckets receivables 0-30 / 31-60 / 61-90 / 90+ with FIFO settlement', () => {
    expect([0, 30, 31, 60, 61, 90, 91].map(agingBucket)).toEqual([
      'current',
      'current',
      'days31to60',
      'days31to60',
      'days61to90',
      'days61to90',
      'over90',
    ]);
    const report = computeAging(entries, 'customer', isoDate('2026-04-30'), 'INR');
    const c1 = report.parties.find((p) => p.partyId === 'c1');
    // 1,000 (Jan) fully settled, 500 of 2,000 (Mar, 60 days) settled -> 1,500 open; 300 (Apr) current
    expect(c1?.buckets.current.equals(money.inr(300))).toBe(true);
    expect(c1?.buckets.days31to60.equals(money.inr(1_500))).toBe(true);
    expect(c1?.buckets.over90.isZero()).toBe(true);
    expect(c1?.total.equals(money.inr(1_800))).toBe(true);
    expect(c1?.openItems.map((i) => i.bucket)).toEqual(['days31to60', 'current']);
    const c2 = report.parties.find((p) => p.partyId === 'c2');
    expect(c2?.buckets.days61to90.equals(money.inr(700))).toBe(true);
    const c3 = report.parties.find((p) => p.partyId === 'c3');
    expect(c3?.buckets.current.equals(money.inr(-50))).toBe(true);
    expect(report.parties.some((p) => p.partyId === 'c4')).toBe(false);
    expect(report.total.equals(money.inr(2_450))).toBe(true);
    expect(report.buckets.days31to60.equals(money.inr(1_500))).toBe(true);
  });

  it('payables age the credit side', () => {
    const report = computeAging(
      [
        party({
          partyId: 'v1',
          journalDate: '2026-01-01',
          credit: money.inr(400),
          sourceType: 'vendor_bill',
        }),
        party({ partyId: 'v1', journalDate: '2026-04-01', debit: money.inr(100) }),
      ],
      'vendor',
      isoDate('2026-04-30'),
      'INR',
    );
    expect(report.parties[0]?.buckets.over90.equals(money.inr(300))).toBe(true);
    expect(computeAging([], 'vendor', isoDate('2026-04-30'), 'INR').parties).toEqual([]);
  });

  it('customer statement carries an opening balance and running balance', () => {
    const statement = buildPartyStatement(
      'c1',
      entries,
      { from: isoDate('2026-03-01'), to: isoDate('2026-04-30') },
      true,
      'INR',
    );
    expect(statement.openingBalance.equals(money.inr(1_000))).toBe(true);
    expect(statement.lines.map((l) => l.runningBalance.amount)).toEqual([
      300_000n,
      150_000n,
      180_000n,
    ]);
    expect(statement.closingBalance.equals(money.inr(1_800))).toBe(true);
    const vendor = buildPartyStatement(
      'v1',
      [party({ partyId: 'v1', journalDate: '2026-04-02', credit: money.inr(400) })],
      { from: isoDate('2026-04-01'), to: isoDate('2026-04-30') },
      false,
      'INR',
    );
    expect(vendor.closingBalance.equals(money.inr(400))).toBe(true);
  });
});

describe('comparison, budgets and expense categories', () => {
  it('compares two P&Ls account by account', () => {
    const current = buildProfitAndLoss(accounts, balances, 'INR');
    const previous = buildProfitAndLoss(
      accounts,
      [
        row(key('sales').id, 0, 8_000),
        row(key('expense_rent').id, 2_000, 0),
        row(key('expense_marketing').id, 300, 0),
      ],
      'INR',
    );
    const cmp = comparePeriods(current, previous, 'INR');
    const sales = cmp.income.find((l) => l.code === '4000');
    expect(sales?.change.equals(money.inr(2_000))).toBe(true);
    expect(sales?.changeBasisPoints).toBe(2_500n);
    const marketing = cmp.expenses.find((l) => l.code === '5150');
    expect(marketing?.current.isZero()).toBe(true);
    expect(marketing?.changeBasisPoints).toBe(-10_000n);
    const cogs = cmp.expenses.find((l) => l.code === '5000');
    expect(cogs?.changeBasisPoints).toBeNull();
    expect(cmp.netProfit.change.equals(money.inr(3_500 - 5_700))).toBe(true);
  });

  it('budget vs actual per month', () => {
    const rent = key('expense_rent');
    const rows = buildBudgetVsActual(
      [
        {
          id: ids.next<'BudgetId'>(),
          organizationId: WELL_KNOWN.organizationA,
          fiscalYearId: ids.next<'FiscalYearId'>(),
          accountId: rent.id,
          branchId: null,
          currency: 'INR',
          periodAmounts: new Map([
            ['2026-04', money.inr(1_500)],
            ['2026-05', money.inr(1_500)],
          ]),
          version: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: ids.next<'BudgetId'>(),
          organizationId: WELL_KNOWN.organizationA,
          fiscalYearId: ids.next<'FiscalYearId'>(),
          accountId: 'ghost' as AccountId,
          branchId: null,
          currency: 'INR',
          periodAmounts: new Map(),
          version: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      [
        { accountId: rent.id, month: '2026-04', debit: money.inr(2_000), credit: money.zero() },
        { accountId: rent.id, month: '2026-04', debit: money.inr(100), credit: money.zero() },
        {
          accountId: 'ghost' as AccountId,
          month: '2026-04',
          debit: money.inr(1),
          credit: money.zero(),
        },
      ],
      accounts,
      ['2026-04', '2026-05'],
      'INR',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.months.map((m) => m.variance.amount)).toEqual([60_000n, -150_000n]);
    expect(rows[0]?.variance.equals(money.inr(-900))).toBe(true);
  });

  it('groups expenses by category', () => {
    const report = buildExpensesByCategory(accounts, balances, 'INR');
    expect(report.total.equals(money.inr(6_500))).toBe(true);
    expect(report.sections.map((s) => [s.groupKey, s.total.amount])).toEqual([
      ['cogs', 400_000n],
      ['operating_expenses', 250_000n],
    ]);
    expect(Money.zero('INR').isZero()).toBe(true);
  });
});
