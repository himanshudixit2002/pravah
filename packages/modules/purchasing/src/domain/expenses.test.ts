import { asId, SequentialIdGenerator } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, compareIsoDates, isoDate, type IsoDate } from './dates';
import { amountPaidOut, buildExpense, type ExpenseDraft } from './expense';
import {
  categoryKeyFrom,
  createExpenseCategory,
  defaultExpenseCategories,
  isCategoryKey,
} from './expense-category';
import {
  advanceSchedule,
  createRecurringExpense,
  dueOccurrences,
  occurrenceOn,
  setRecurringActive,
  type RecurringExpenseDraft,
} from './recurring-expense';
import { documentTotals } from './taxes';
import { FIXTURE_NOW, FIXTURE_ORG, fixtureId, inr, intraStateTax } from './testing/fixtures';
import { DEFAULT_EXPENSE_CATEGORIES, RECURRENCE_FREQUENCIES } from './types';

function taxed(amount: number, rate: number) {
  const { taxes, breakup } = intraStateTax([
    { taxableAmount: inr(amount), taxRateBasisPoints: rate },
  ]);
  const totals = documentTotals(
    [{ taxableAmount: inr(amount), taxAmount: taxes[0] ?? inr(0) }],
    'INR',
    false,
  );
  return { totals, taxBreakup: breakup };
}

function expenseDraft(overrides: Partial<ExpenseDraft> = {}): ExpenseDraft {
  return {
    id: fixtureId(),
    organizationId: FIXTURE_ORG,
    categoryKey: 'utilities',
    description: ' Electricity March ',
    vendorId: null,
    payeeName: ' MSEB ',
    branchId: null,
    at: FIXTURE_NOW,
    currency: 'INR',
    taxRateBasisPoints: 1800,
    ...taxed(1000, 1800),
    method: 'upi',
    paidFromAccountId: null,
    reference: null,
    receiptFileId: asId('40000000-0000-4000-8000-000000000001'),
    recurringExpenseId: null,
    occurrenceOn: null,
    now: FIXTURE_NOW,
    ...overrides,
  };
}

describe('expense', () => {
  it('records a taxed expense with trimmed text', () => {
    const built = buildExpense(expenseDraft());
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.value).toMatchObject({
      description: 'Electricity March',
      payeeName: 'MSEB',
      number: null,
    });
    expect(built.value.totals.taxTotal.amount).toBe(18_000n);
    expect(amountPaidOut(built.value).amount).toBe(118_000n);
  });

  it('validates category, description, amount, occurrence and tax consistency', () => {
    expect(buildExpense(expenseDraft({ categoryKey: 'Bad Key' })).ok).toBe(false);
    expect(buildExpense(expenseDraft({ description: ' ' })).ok).toBe(false);
    expect(buildExpense(expenseDraft({ payeeName: 'x'.repeat(201) })).ok).toBe(false);
    expect(buildExpense(expenseDraft({ reference: 'r'.repeat(65) })).ok).toBe(false);
    expect(buildExpense(expenseDraft(taxed(0, 0))).ok).toBe(false);
    expect(buildExpense(expenseDraft({ recurringExpenseId: fixtureId() })).ok).toBe(false);
    const tampered = taxed(1000, 1800);
    const result = buildExpense(expenseDraft({ ...tampered, taxBreakup: [] }));
    expect(!result.ok && result.error.code).toBe('PURCHASING_TOTALS_MISMATCH');
  });
});

describe('expense categories', () => {
  it('derives stable keys from names', () => {
    expect(categoryKeyFrom('Office Supplies & Stationery')).toBe('office_supplies_stationery');
    expect(categoryKeyFrom('  2024 Repairs ')).toBe('repairs');
    expect(categoryKeyFrom('!!')).toBeNull();
    expect(isCategoryKey('bank_charges')).toBe(true);
    expect(isCategoryKey('Bank')).toBe(false);
  });

  it('creates custom categories and seeds the defaults', () => {
    const created = createExpenseCategory({
      id: fixtureId(),
      organizationId: FIXTURE_ORG,
      name: 'Repairs',
      now: FIXTURE_NOW,
    });
    expect(created.ok && created.value).toMatchObject({
      key: 'repairs',
      isSystem: false,
      isActive: true,
    });
    expect(
      createExpenseCategory({
        id: fixtureId(),
        organizationId: FIXTURE_ORG,
        name: 'X',
        now: FIXTURE_NOW,
      }).ok,
    ).toBe(false);
    expect(
      createExpenseCategory({
        id: fixtureId(),
        organizationId: FIXTURE_ORG,
        name: 'Repairs',
        key: 'Bad',
        now: FIXTURE_NOW,
      }).ok,
    ).toBe(false);
    const defaults = defaultExpenseCategories(
      FIXTURE_ORG,
      new SequentialIdGenerator(),
      FIXTURE_NOW,
    );
    expect(defaults.map((c) => c.key)).toEqual(DEFAULT_EXPENSE_CATEGORIES.map((c) => c.key));
    expect(defaults.every((c) => c.isSystem)).toBe(true);
  });
});

function recurringDraft(overrides: Partial<RecurringExpenseDraft> = {}): RecurringExpenseDraft {
  return {
    id: fixtureId(),
    organizationId: FIXTURE_ORG,
    name: 'Shop rent',
    categoryKey: 'rent',
    description: 'Monthly rent',
    vendorId: null,
    branchId: null,
    currency: 'INR',
    taxRateBasisPoints: 0,
    ...taxed(25_000, 0),
    method: 'bank_transfer',
    paidFromAccountId: null,
    frequency: 'monthly',
    startOn: isoDate('2026-01-31'),
    endOn: null,
    now: FIXTURE_NOW,
    ...overrides,
  };
}

describe('recurring schedule', () => {
  it('anchors months on the start date and clamps to the month end', () => {
    const start = isoDate('2026-01-31');
    expect([0, 1, 2, 3].map((k) => occurrenceOn(start, 'monthly', k))).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
    expect(occurrenceOn(isoDate('2028-02-29'), 'yearly', 1)).toBe('2029-02-28');
    expect(occurrenceOn(isoDate('2026-11-30'), 'quarterly', 1)).toBe('2027-02-28');
    expect(occurrenceOn(isoDate('2026-04-01'), 'weekly', 2)).toBe('2026-04-15');
  });

  it('lists due occurrences up to today and the end date, and advances one at a time', () => {
    const created = createRecurringExpense(recurringDraft({ endOn: isoDate('2026-04-15') }));
    if (!created.ok) throw new Error(created.error.toString());
    expect(created.value.nextRunOn).toBe('2026-01-31');
    expect(dueOccurrences(created.value, isoDate('2026-03-31'))).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
    ]);
    expect(dueOccurrences(created.value, isoDate('2026-12-31'), 2)).toHaveLength(2);
    let current = created.value;
    for (const date of dueOccurrences(created.value, isoDate('2026-12-31'))) {
      const advanced = advanceSchedule(current, date, FIXTURE_NOW);
      if (!advanced.ok) throw new Error('advance');
      current = advanced.value;
    }
    expect(current).toMatchObject({ occurrencesRun: 3, lastRunOn: '2026-03-31', nextRunOn: null });
    expect(dueOccurrences(current, isoDate('2027-01-01'))).toEqual([]);
  });

  it('refuses running an occurrence out of turn and skips paused templates', () => {
    const created = createRecurringExpense(recurringDraft());
    if (!created.ok) throw new Error('create');
    const outOfTurn = advanceSchedule(created.value, isoDate('2026-02-28'), FIXTURE_NOW);
    expect(!outOfTurn.ok && outOfTurn.error.code).toBe('CONFLICT');
    const paused = setRecurringActive(created.value, false, FIXTURE_NOW);
    expect(dueOccurrences(paused, isoDate('2026-12-31'))).toEqual([]);
    expect(setRecurringActive(paused, false, FIXTURE_NOW)).toBe(paused);
  });

  it('validates the template', () => {
    expect(createRecurringExpense(recurringDraft({ name: 'x' })).ok).toBe(false);
    expect(createRecurringExpense(recurringDraft({ categoryKey: 'Rent' })).ok).toBe(false);
    expect(createRecurringExpense(recurringDraft({ description: '' })).ok).toBe(false);
    const ended = createRecurringExpense(recurringDraft({ endOn: isoDate('2025-12-31') }));
    expect(!ended.ok && ended.error.code).toBe('PURCHASING_INVALID_SCHEDULE');
    expect(createRecurringExpense(recurringDraft(taxed(0, 0))).ok).toBe(false);
  });

  it('produces strictly increasing dates that never drift from the anchor (property)', () => {
    const dateArb = fc
      .integer({ min: 0, max: 3650 })
      .map((offset) => addDays(isoDate('2024-01-01'), offset));
    fc.assert(
      fc.property(
        dateArb,
        fc.constantFrom(...RECURRENCE_FREQUENCIES),
        fc.integer({ min: 1, max: 40 }),
        (start, frequency, k) => {
          const previous: IsoDate = occurrenceOn(start, frequency, k - 1);
          const next: IsoDate = occurrenceOn(start, frequency, k);
          expect(compareIsoDates(previous, next)).toBe(-1);
          if (frequency !== 'weekly') {
            const day = Number(start.slice(8));
            const nextDay = Number(next.slice(8));
            expect(nextDay === day || nextDay < day).toBe(true);
          }
        },
      ),
    );
  });
});
