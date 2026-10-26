import { unwrapOrThrow } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createAccountingTestKit,
  TEST_ACCOUNTANT,
  type AccountingTestKit,
} from '../infrastructure/test-kit';

const inr = (major: number) => ({ amount: String(Math.round(major * 100)), currency: 'INR' });

describe('fiscal year close', () => {
  let kit: AccountingTestKit;
  beforeEach(async () => {
    kit = createAccountingTestKit();
    await kit.seedChart();
    await kit.postSimple('2026-04-05', 'bank', 'opening_balance_equity', 1_00_000, 'capital');
    await kit.postSimple('2026-06-10', 'ar', 'sales', 50_000, 'sale');
    await kit.postSimple('2026-07-10', 'cogs', 'inventory', 20_000, 'cogs');
    await kit.postSimple('2026-09-10', 'expense_rent', 'bank', 12_000, 'rent');
  });

  it('posts closing entries into retained earnings, locks the year and opens the next', async () => {
    const fy = unwrapOrThrow(
      await kit.module.queries.listFiscalYears.execute({}, kit.ownerContext()),
    )[0];
    if (!fy) throw new Error('fy');
    const forbidden = await kit.module.useCases.closeFiscalYear.execute(
      { fiscalYearId: fy.id },
      kit.memberContext(TEST_ACCOUNTANT, ['ledger.post']),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const closed = await kit.module.useCases.closeFiscalYear.execute(
      { fiscalYearId: fy.id },
      kit.ownerContext(),
    );
    expect(closed.ok).toBe(true);
    if (!closed.ok) return;
    expect(closed.value.fiscalYear).toMatchObject({ status: 'closed', label: '2026-27' });
    expect(closed.value.nextFiscalYear).toMatchObject({ label: '2027-28', status: 'open' });
    expect(closed.value.closingJournal).toMatchObject({
      journalDate: '2027-03-31',
      sourceType: 'fiscal_year_close',
      sourceId: fy.id,
      status: 'posted',
    });
    const closing = closed.value.closingJournal;
    const retained = closing?.lines.find(
      (l) => l.accountId === kit.account('retained_earnings').id,
    );
    expect(retained?.credit).toEqual(inr(18_000));
    const periods = unwrapOrThrow(
      await kit.module.queries.listPeriods.execute({ fiscalYearId: fy.id }, kit.ownerContext()),
    );
    expect(periods.every((p) => p.status === 'locked')).toBe(true);
    expect(kit.bus.ofName('PeriodLocked')).toHaveLength(12);
    // Pre-closing P&L still shows the year's result; the balance sheet moved it to retained earnings.
    const pl = unwrapOrThrow(
      await kit.module.queries.getProfitAndLoss.execute(
        { from: '2026-04-01', to: '2027-03-31' },
        kit.ownerContext(),
      ),
    );
    expect(pl.netProfit).toEqual(inr(18_000));
    const postClosing = unwrapOrThrow(
      await kit.module.queries.getProfitAndLoss.execute(
        { from: '2026-04-01', to: '2027-03-31', includeClosing: true },
        kit.ownerContext(),
      ),
    );
    expect(postClosing.netProfit).toEqual(inr(0));
    const bs = unwrapOrThrow(
      await kit.module.queries.getBalanceSheet.execute({ asOf: '2027-03-31' }, kit.ownerContext()),
    );
    expect(bs.isBalanced).toBe(true);
    expect(bs.currentEarnings).toEqual(inr(0));
    expect(
      bs.equity
        .flatMap((s) => s.lines)
        .find((l) => l.accountId === kit.account('retained_earnings').id)?.amount,
    ).toEqual(inr(18_000));
    expect(bs.totalAssets).toEqual(inr(1_18_000));
    // Opening balances of the next year: the balance sheet on day one equals the closing one.
    const next = unwrapOrThrow(
      await kit.module.queries.getBalanceSheet.execute({ asOf: '2027-04-01' }, kit.ownerContext()),
    );
    expect(next.totalAssets).toEqual(bs.totalAssets);
    const again = await kit.module.useCases.closeFiscalYear.execute(
      { fiscalYearId: fy.id },
      kit.ownerContext(),
    );
    expect(!again.ok && again.error.code).toBe('ACCT_FISCAL_YEAR_CLOSED');
    const late = await kit.module.useCases.postManualJournal.execute(
      {
        journalDate: '2026-12-01',
        narration: 'late',
        lines: [
          { accountId: kit.account('expense_rent').id, debit: inr(1) },
          { accountId: kit.account('bank').id, credit: inr(1) },
        ],
      },
      kit.ownerContext(),
    );
    expect(!late.ok && late.error.code).toBe('ACCT_PERIOD_LOCKED');
    const missing = await kit.module.useCases.closeFiscalYear.execute(
      { fiscalYearId: '00000000-0000-4000-8000-00000000dead' },
      kit.ownerContext(),
    );
    expect(!missing.ok && missing.error.code).toBe('ACCT_FISCAL_YEAR_NOT_FOUND');
  });

  it('closing a year with no activity posts no journal', async () => {
    const fresh = createAccountingTestKit();
    await fresh.seedChart();
    const ensured = unwrapOrThrow(
      await fresh.module.queries.ensurePeriod.execute({ date: '2028-06-01' }, fresh.ownerContext()),
    );
    const closed = await fresh.module.useCases.closeFiscalYear.execute(
      { fiscalYearId: ensured.fiscalYear.id },
      fresh.ownerContext(),
    );
    expect(closed.ok && closed.value.closingJournal).toBeNull();
    expect(closed.ok && closed.value.nextFiscalYear.label).toBe('2029-30');
  });

  it('closes years in order, so each result reaches retained earnings once', async () => {
    const ensured = unwrapOrThrow(
      await kit.module.queries.ensurePeriod.execute({ date: '2027-06-01' }, kit.ownerContext()),
    );
    const early = await kit.module.useCases.closeFiscalYear.execute(
      { fiscalYearId: ensured.fiscalYear.id },
      kit.ownerContext(),
    );
    expect(!early.ok && early.error.code).toBe('ACCT_PREVIOUS_YEAR_OPEN');
    const first = unwrapOrThrow(
      await kit.module.queries.ensurePeriod.execute({ date: '2026-06-01' }, kit.ownerContext()),
    );
    const closedFirst = await kit.module.useCases.closeFiscalYear.execute(
      { fiscalYearId: first.fiscalYear.id },
      kit.ownerContext(),
    );
    expect(closedFirst.ok && closedFirst.value.closingJournal?.journalDate).toBe('2027-03-31');
    const retained = closedFirst.ok
      ? closedFirst.value.closingJournal?.lines.find(
          (l) => l.accountId === kit.account('retained_earnings').id,
        )
      : null;
    expect(retained?.credit).toEqual(inr(18_000));
    const closedSecond = await kit.module.useCases.closeFiscalYear.execute(
      { fiscalYearId: ensured.fiscalYear.id },
      kit.ownerContext(),
    );
    // Nothing happened in 2027-28, so its close posts no journal and moves nothing twice.
    expect(closedSecond.ok && closedSecond.value.closingJournal).toBeNull();
    expect(closedSecond.ok && closedSecond.value.fiscalYear.status).toBe('closed');
  });
});

describe('opening balances', () => {
  let kit: AccountingTestKit;
  beforeEach(async () => {
    kit = createAccountingTestKit();
    await kit.seedChart();
  });

  it('imports balanced against opening balance equity, once per date', async () => {
    const loan = kit.accounts().find((a) => a.code === '2300');
    if (!loan) throw new Error('loan');
    const input = {
      asOf: '2026-03-31',
      entries: [
        { accountId: kit.account('bank').id, debit: inr(80_000) },
        { accountId: kit.account('inventory').id, debit: inr(20_000) },
        { accountId: loan.id, credit: inr(30_000) },
      ],
    };
    const imported = await kit.module.useCases.importOpeningBalances.execute(
      input,
      kit.ownerContext(),
    );
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.value).toMatchObject({
      sourceType: 'opening_balance',
      sourceId: '2026-03-31',
      journalDate: '2026-03-31',
      status: 'posted',
    });
    expect(imported.value.lines.at(-1)).toMatchObject({
      accountId: kit.account('opening_balance_equity').id,
      credit: inr(70_000),
    });
    const again = await kit.module.useCases.importOpeningBalances.execute(
      input,
      kit.ownerContext(),
    );
    expect(again.ok && again.value.id).toBe(imported.value.id);
    const bs = unwrapOrThrow(
      await kit.module.queries.getBalanceSheet.execute({ asOf: '2026-03-31' }, kit.ownerContext()),
    );
    expect(bs.isBalanced).toBe(true);
    expect(bs.totalAssets).toEqual(inr(1_00_000));
    const later = await kit.module.useCases.importOpeningBalances.execute(
      { ...input, asOf: '2026-04-30' },
      kit.ownerContext(),
    );
    expect(!later.ok && later.error.code).toBe('ACCT_OPENING_BALANCE_INVALID');
    const invalid = await kit.module.useCases.importOpeningBalances.execute(
      {
        asOf: '2025-03-31',
        entries: [{ accountId: kit.account('bank').id, debit: inr(1), credit: inr(1) }],
      },
      kit.ownerContext(),
    );
    expect(!invalid.ok && invalid.error.code).toBe('ACCT_OPENING_BALANCE_INVALID');
    const forbidden = await kit.module.useCases.importOpeningBalances.execute(
      input,
      kit.memberContext(TEST_ACCOUNTANT, ['ledger.view']),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
  });
});
