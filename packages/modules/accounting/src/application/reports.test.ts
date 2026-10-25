import { unwrapOrThrow } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { credit, debit } from '../domain/journal-line';
import {
  createAccountingTestKit,
  TEST_ACCOUNTANT,
  type AccountingTestKit,
} from '../infrastructure/test-kit';

const inr = (major: number) => ({ amount: String(Math.round(major * 100)), currency: 'INR' });
const CUSTOMER = '00000000-0000-4000-8000-00000000c001';
const VENDOR = '00000000-0000-4000-8000-00000000d001';

describe('reports', () => {
  let kit: AccountingTestKit;
  beforeEach(async () => {
    kit = createAccountingTestKit({ now: '2026-07-31T09:00:00.000Z' });
    await kit.seedChart();
    const a = (k: string) => kit.account(k).id;
    // Capital, a credit sale with GST, COGS, a part receipt, a vendor bill paid, rent, a machine and depreciation.
    await kit.postSimple('2026-04-01', 'bank', 'opening_balance_equity', 1_00_000, 'capital');
    await kit.post({
      date: '2026-04-10',
      narration: 'Invoice INV-1',
      sourceType: 'invoice',
      sourceId: '00000000-0000-4000-8000-00000000f001',
      lines: [
        debit(a('ar'), kit.inr(11_800), { partyType: 'customer', partyId: CUSTOMER }),
        credit(a('sales'), kit.inr(10_000)),
        credit(a('gst_output_cgst'), kit.inr(900), { taxType: 'CGST', taxRateBasisPoints: 900n }),
        credit(a('gst_output_sgst'), kit.inr(900), { taxType: 'SGST', taxRateBasisPoints: 900n }),
      ],
    });
    await kit.post({
      date: '2026-04-10',
      narration: 'COGS',
      sourceType: 'inventory_issue',
      sourceId: '00000000-0000-4000-8000-00000000f001',
      lines: [debit(a('cogs'), kit.inr(4_000)), credit(a('inventory'), kit.inr(4_000))],
    });
    await kit.post({
      date: '2026-05-20',
      narration: 'Receipt',
      sourceType: 'invoice_payment',
      sourceId: '00000000-0000-4000-8000-00000000f002',
      lines: [
        debit(a('bank'), kit.inr(5_000)),
        credit(a('ar'), kit.inr(5_000), { partyType: 'customer', partyId: CUSTOMER }),
      ],
    });
    await kit.post({
      date: '2026-05-05',
      narration: 'Vendor bill B-1',
      sourceType: 'vendor_bill',
      sourceId: '00000000-0000-4000-8000-00000000e001',
      lines: [
        debit(a('inventory'), kit.inr(3_000)),
        debit(a('gst_input'), kit.inr(540), { taxType: 'CGST' }),
        credit(a('ap'), kit.inr(3_540), { partyType: 'vendor', partyId: VENDOR }),
      ],
    });
    await kit.postSimple('2026-06-15', 'expense_rent', 'bank', 2_000, 'rent');
    await kit.postSimple('2026-06-20', 'fixed_assets', 'bank', 20_000, 'machine');
    await kit.postSimple(
      '2026-06-30',
      'depreciation_expense',
      'accumulated_depreciation',
      500,
      'depreciation',
    );
  });

  it('trial balance balances and carries opening balances across the range boundary', async () => {
    const tb = unwrapOrThrow(
      await kit.module.queries.getTrialBalance.execute(
        { from: '2026-05-01', to: '2026-06-30' },
        kit.memberContext(TEST_ACCOUNTANT, ['ledger.view']),
      ),
    );
    expect(tb.isBalanced).toBe(true);
    const bank = tb.rows.find((r) => r.code === '1100');
    expect(bank?.openingDebit).toEqual(inr(1_00_000));
    expect(bank?.closingDebit).toEqual(inr(83_000));
    const ar = tb.rows.find((r) => r.code === '1200');
    expect(ar?.openingDebit).toEqual(inr(11_800));
    expect(ar?.credit).toEqual(inr(5_000));
    const forbidden = await kit.module.queries.getTrialBalance.execute(
      { from: '2026-05-01', to: '2026-06-30' },
      kit.memberContext(TEST_ACCOUNTANT, ['ledger.post']),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const invalid = await kit.module.queries.getTrialBalance.execute(
      { from: 'yesterday', to: '2026-06-30' },
      kit.ownerContext(),
    );
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
  });

  it('P&L, balance sheet and cash flow agree with each other', async () => {
    const pl = unwrapOrThrow(
      await kit.module.queries.getProfitAndLoss.execute(
        { from: '2026-04-01', to: '2026-06-30' },
        kit.ownerContext(),
      ),
    );
    expect(pl.totalIncome).toEqual(inr(10_000));
    expect(pl.totalExpenses).toEqual(inr(6_500));
    expect(pl.netProfit).toEqual(inr(3_500));
    const bs = unwrapOrThrow(
      await kit.module.queries.getBalanceSheet.execute({ asOf: '2026-06-30' }, kit.ownerContext()),
    );
    expect(bs.isBalanced).toBe(true);
    expect(bs.currentEarnings).toEqual(inr(3_500));
    expect(bs.totalLiabilities).toEqual(inr(5_340));
    const cf = unwrapOrThrow(
      await kit.module.queries.getCashFlow.execute(
        { from: '2026-04-01', to: '2026-06-30' },
        kit.ownerContext(),
      ),
    );
    expect(cf.reconciles).toBe(true);
    expect(cf.netProfit).toEqual(inr(3_500));
    expect(cf.depreciation).toEqual(inr(500));
    expect(cf.investing.total).toEqual(inr(-20_000));
    expect(cf.financing.total).toEqual(inr(1_00_000));
    expect(cf.openingCash).toEqual(inr(0));
    expect(cf.closingCash).toEqual(inr(83_000));
    const expenses = unwrapOrThrow(
      await kit.module.queries.getExpensesByCategory.execute(
        { from: '2026-04-01', to: '2026-06-30' },
        kit.ownerContext(),
      ),
    );
    expect(expenses.total).toEqual(inr(6_500));
    expect(expenses.sections.map((s) => s.groupKey)).toEqual(['cogs', 'operating_expenses']);
  });

  it('general ledger, day book and registers drill down to journals', async () => {
    const gl = unwrapOrThrow(
      await kit.module.queries.getGeneralLedger.execute(
        { accountId: kit.account('ar').id, from: '2026-05-01', to: '2026-06-30' },
        kit.ownerContext(),
      ),
    );
    expect(gl.openingBalance).toEqual(inr(11_800));
    expect(gl.lines).toHaveLength(1);
    expect(gl.lines[0]?.entry).toMatchObject({ sourceType: 'invoice_payment', partyId: CUSTOMER });
    expect(gl.closingBalance).toEqual(inr(6_800));
    const unknown = await kit.module.queries.getGeneralLedger.execute(
      { accountId: '00000000-0000-4000-8000-00000000dead', from: '2026-05-01', to: '2026-06-30' },
      kit.ownerContext(),
    );
    expect(!unknown.ok && unknown.error.code).toBe('ACCT_ACCOUNT_NOT_FOUND');
    const dayBook = unwrapOrThrow(
      await kit.module.queries.getDayBook.execute(
        { from: '2026-04-01', to: '2026-04-30' },
        kit.ownerContext(),
      ),
    );
    expect(dayBook.days.map((d) => d.date)).toEqual(['2026-04-01', '2026-04-10']);
    expect(dayBook.days[1]?.journals).toHaveLength(2);
    const sales = unwrapOrThrow(
      await kit.module.queries.getSalesRegister.execute(
        { from: '2026-04-01', to: '2026-06-30' },
        kit.ownerContext(),
      ),
    );
    expect(sales.rows).toHaveLength(1);
    expect(sales.rows[0]).toMatchObject({
      partyId: CUSTOMER,
      taxable: inr(10_000),
      tax: inr(1_800),
      total: inr(11_800),
    });
    const purchases = unwrapOrThrow(
      await kit.module.queries.getPurchaseRegister.execute(
        { from: '2026-04-01', to: '2026-06-30' },
        kit.ownerContext(),
      ),
    );
    expect(purchases.rows[0]).toMatchObject({
      partyId: VENDOR,
      taxable: inr(3_000),
      tax: inr(540),
      total: inr(3_540),
    });
  });

  it('aging and party statements', async () => {
    const receivables = unwrapOrThrow(
      await kit.module.queries.getAging.execute(
        { partyType: 'customer', asOf: '2026-06-30' },
        kit.ownerContext(),
      ),
    );
    expect(receivables.total).toEqual(inr(6_800));
    expect(receivables.parties[0]?.buckets.days61to90).toEqual(inr(6_800));
    expect(receivables.parties[0]?.openItems[0]).toMatchObject({
      sourceType: 'invoice',
      ageDays: 81,
    });
    const payables = unwrapOrThrow(
      await kit.module.queries.getAging.execute(
        { partyType: 'vendor', asOf: '2026-06-30' },
        kit.ownerContext(),
      ),
    );
    expect(payables.parties[0]?.buckets.days31to60).toEqual(inr(3_540));
    const statement = unwrapOrThrow(
      await kit.module.queries.getPartyStatement.execute(
        { partyType: 'customer', partyId: CUSTOMER, from: '2026-05-01', to: '2026-06-30' },
        kit.ownerContext(),
      ),
    );
    expect(statement.openingBalance).toEqual(inr(11_800));
    expect(statement.lines).toHaveLength(1);
    expect(statement.closingBalance).toEqual(inr(6_800));
    const vendor = unwrapOrThrow(
      await kit.module.queries.getPartyStatement.execute(
        { partyType: 'vendor', partyId: VENDOR, from: '2026-04-01', to: '2026-06-30' },
        kit.ownerContext(),
      ),
    );
    expect(vendor.closingBalance).toEqual(inr(3_540));
  });

  it('period comparison and budget vs actual', async () => {
    const cmp = unwrapOrThrow(
      await kit.module.queries.comparePeriods.execute(
        {
          current: { from: '2026-06-01', to: '2026-06-30' },
          previous: { from: '2026-04-01', to: '2026-04-30' },
        },
        kit.ownerContext(),
      ),
    );
    expect(cmp.netProfit.previous).toEqual(inr(6_000));
    expect(cmp.netProfit.current).toEqual(inr(-2_500));
    expect(cmp.income.find((l) => l.code === '4000')?.changeBasisPoints).toBe('-10000');
    const fy = unwrapOrThrow(
      await kit.module.queries.listFiscalYears.execute({}, kit.ownerContext()),
    )[0];
    if (!fy) throw new Error('fy');
    const budget = await kit.module.useCases.setBudget.execute(
      {
        fiscalYearId: fy.id,
        accountId: kit.account('expense_rent').id,
        periodAmounts: [
          { month: '2026-06', amount: inr(1_500) },
          { month: '2026-07', amount: inr(1_500) },
        ],
      },
      kit.ownerContext(),
    );
    expect(budget.ok && budget.value.total).toEqual(inr(3_000));
    const replaced = await kit.module.useCases.setBudget.execute(
      {
        fiscalYearId: fy.id,
        accountId: kit.account('expense_rent').id,
        periodAmounts: [{ month: '2026-06', amount: inr(1_800) }],
      },
      kit.ownerContext(),
    );
    expect(replaced.ok && replaced.value.id).toBe(budget.ok ? budget.value.id : null);
    expect(replaced.ok && replaced.value.version).toBe(2);
    const outside = await kit.module.useCases.setBudget.execute(
      {
        fiscalYearId: fy.id,
        accountId: kit.account('expense_rent').id,
        periodAmounts: [{ month: '2028-01', amount: inr(1) }],
      },
      kit.ownerContext(),
    );
    expect(!outside.ok && outside.error.code).toBe('ACCT_BUDGET_INVALID');
    const noFy = await kit.module.useCases.setBudget.execute(
      {
        fiscalYearId: '00000000-0000-4000-8000-00000000dead',
        accountId: kit.account('expense_rent').id,
        periodAmounts: [{ month: '2026-06', amount: inr(1) }],
      },
      kit.ownerContext(),
    );
    expect(!noFy.ok && noFy.error.code).toBe('ACCT_FISCAL_YEAR_NOT_FOUND');
    const noAccount = await kit.module.useCases.setBudget.execute(
      {
        fiscalYearId: fy.id,
        accountId: '00000000-0000-4000-8000-00000000dead',
        periodAmounts: [{ month: '2026-06', amount: inr(1) }],
      },
      kit.ownerContext(),
    );
    expect(!noAccount.ok && noAccount.error.code).toBe('ACCT_ACCOUNT_NOT_FOUND');
    const bva = unwrapOrThrow(
      await kit.module.queries.getBudgetVsActual.execute(
        { fiscalYearId: fy.id },
        kit.ownerContext(),
      ),
    );
    expect(bva.months).toHaveLength(12);
    expect(bva.rows).toHaveLength(1);
    expect(bva.rows[0]?.months.find((m) => m.month === '2026-06')).toMatchObject({
      budget: inr(1_800),
      actual: inr(2_000),
      variance: inr(200),
    });
    const budgets = unwrapOrThrow(
      await kit.module.queries.listBudgets.execute({ fiscalYearId: fy.id }, kit.ownerContext()),
    );
    expect(budgets).toHaveLength(1);
    const noFyReport = await kit.module.queries.getBudgetVsActual.execute(
      { fiscalYearId: '00000000-0000-4000-8000-00000000dead' },
      kit.ownerContext(),
    );
    expect(!noFyReport.ok && noFyReport.error.code).toBe('ACCT_FISCAL_YEAR_NOT_FOUND');
  });
});
