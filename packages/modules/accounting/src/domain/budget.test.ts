import { Money, SequentialIdGenerator } from '@pravah/kernel';
import { WELL_KNOWN, money } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { budgetTotal, monthsOfRange, validateBudgetAmounts, type Budget } from './budget';
import { isoDate } from './dates';

describe('budgets', () => {
  it('validates month keys, currency, sign and duplicates', () => {
    const ok = validateBudgetAmounts(
      [
        { month: '2026-04', amount: money.inr(100) },
        { month: '2026-05', amount: money.inr(50) },
      ],
      'INR',
    );
    expect(ok.ok && [...ok.value.keys()]).toEqual(['2026-04', '2026-05']);
    const code = (entries: { month: string; amount: Money }[]) => {
      const r = validateBudgetAmounts(entries, 'INR');
      return r.ok ? 'ok' : r.error.details;
    };
    expect(code([{ month: '2026-13', amount: money.inr(1) }])).toMatchObject({ field: 'month' });
    expect(code([{ month: '2026-04', amount: Money.of(1, 'USD') }])).toMatchObject({
      field: 'currency',
    });
    expect(code([{ month: '2026-04', amount: money.inr(-1) }])).toMatchObject({ field: 'amount' });
    expect(
      code([
        { month: '2026-04', amount: money.inr(1) },
        { month: '2026-04', amount: money.inr(2) },
      ]),
    ).toMatchObject({ duplicate: '2026-04' });
  });

  it('totals the months', () => {
    const ids = new SequentialIdGenerator();
    const budget: Budget = {
      id: ids.next<'BudgetId'>(),
      organizationId: WELL_KNOWN.organizationA,
      fiscalYearId: ids.next<'FiscalYearId'>(),
      accountId: ids.next<'AccountId'>(),
      branchId: null,
      currency: 'INR',
      periodAmounts: new Map([
        ['2026-04', money.inr(100)],
        ['2026-05', money.inr(250)],
      ]),
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    expect(budgetTotal(budget).equals(money.inr(350))).toBe(true);
  });

  it('lists the months of a fiscal year across the calendar boundary', () => {
    const months = monthsOfRange(isoDate('2026-04-01'), isoDate('2027-03-31'));
    expect(months).toHaveLength(12);
    expect(months[0]).toBe('2026-04');
    expect(months.at(-1)).toBe('2027-03');
    expect(monthsOfRange(isoDate('2026-04-15'), isoDate('2026-04-20'))).toEqual(['2026-04']);
    expect(monthsOfRange(isoDate('2026-05-01'), isoDate('2026-04-30'))).toEqual([]);
  });
});
