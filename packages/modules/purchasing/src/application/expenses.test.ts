import { describe, expect, it } from 'vitest';
import { buildGstin } from '../domain/gstin';
import {
  MAIN_BRANCH_A,
  SECOND_BRANCH_A,
  createPurchasingTestKit,
} from '../infrastructure/test-kit';

const RECEIPT_FILE = '77777777-0000-4000-8000-000000000001';

describe('expenses', () => {
  it('records an expense with GST input added on top and announces ExpenseRecorded', async () => {
    const kit = createPurchasingTestKit();
    const recorded = await kit.module.useCases.recordExpense.execute(
      {
        categoryKey: 'software',
        description: 'Accounting app, April',
        amount: { amount: '100000', currency: 'INR' },
        taxRateBasisPoints: 1800,
        method: 'card',
        receiptFileId: RECEIPT_FILE,
        branchId: MAIN_BRANCH_A,
      },
      kit.ownerA,
    );
    expect(recorded.ok).toBe(true);
    if (!recorded.ok) return;
    expect(recorded.value).toMatchObject({
      number: 'EXP/2026-27/0001',
      totals: {
        subtotal: { amount: '100000' },
        taxTotal: { amount: '18000' },
        total: { amount: '118000' },
      },
      receiptFileId: RECEIPT_FILE,
    });
    expect(kit.bus.ofName('ExpenseRecorded')[0]?.payload).toMatchObject({
      categoryKey: 'software',
      amount: { amount: '100000' },
      taxAmount: { amount: '18000' },
      paidFromAccountId: null,
      receiptFileId: RECEIPT_FILE,
    });
  });

  it('splits an amount that includes GST and charges IGST for another state', async () => {
    const kit = createPurchasingTestKit();
    const recorded = await kit.module.useCases.recordExpense.execute(
      {
        categoryKey: 'marketing',
        description: 'Flyers',
        amount: { amount: '11800', currency: 'INR' },
        amountIncludesTax: true,
        taxRateBasisPoints: 1800,
        supplierStateCode: '29',
        method: 'upi',
      },
      kit.ownerA,
    );
    expect(recorded.ok && recorded.value.totals).toMatchObject({
      subtotal: { amount: '10000' },
      taxTotal: { amount: '1800' },
      total: { amount: '11800' },
    });
    expect(recorded.ok && recorded.value.taxBreakup.map((b) => b.taxType)).toEqual(['IGST']);
  });

  it('refuses unknown categories, GST from unregistered vendors, foreign branches and missing permission', async () => {
    const kit = createPurchasingTestKit();
    const base = {
      description: 'Something',
      amount: { amount: '1000', currency: 'INR' },
      method: 'cash' as const,
    };
    const unknown = await kit.module.useCases.recordExpense.execute(
      { ...base, categoryKey: 'travel' },
      kit.ownerA,
    );
    expect(!unknown.ok && unknown.error.code).toBe('PURCHASING_CATEGORY_NOT_FOUND');
    const kirana = await kit.seedVendor({ name: 'Kirana', gstTreatment: 'unregistered' });
    const gst = await kit.module.useCases.recordExpense.execute(
      { ...base, categoryKey: 'misc', vendorId: kirana.id, taxRateBasisPoints: 500 },
      kit.ownerA,
    );
    expect(!gst.ok && gst.error.code).toBe('VALIDATION_FAILED');
    const scoped = kit.context({ branchIds: [MAIN_BRANCH_A] });
    const wrongBranch = await kit.module.useCases.recordExpense.execute(
      { ...base, categoryKey: 'misc', branchId: SECOND_BRANCH_A },
      scoped,
    );
    expect(!wrongBranch.ok && wrongBranch.error.code).toBe('FORBIDDEN');
    const buyer = kit.context({ permissions: ['purchase.manage'] });
    const forbidden = await kit.module.useCases.recordExpense.execute(
      { ...base, categoryKey: 'misc' },
      buyer,
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    kit.entitlements.deny('accounting.basic');
    const gated = await kit.module.useCases.recordExpense.execute(
      { ...base, categoryKey: 'misc' },
      kit.ownerA,
    );
    expect(!gated.ok && gated.error.code).toBe('FEATURE_NOT_IN_PLAN');
  });

  it('records idempotently and against a registered vendor', async () => {
    const kit = createPurchasingTestKit();
    const vendor = await kit.seedVendor({
      gstTreatment: 'registered',
      gstin: buildGstin('27', 'AAPFU0939F'),
    });
    const input = {
      categoryKey: 'utilities',
      description: 'Internet',
      vendorId: vendor.id,
      amount: { amount: '99900', currency: 'INR' },
      taxRateBasisPoints: 1800,
      method: 'netbanking' as const,
      idempotencyKey: 'exp-key-0001',
    };
    const first = await kit.module.useCases.recordExpense.execute(input, kit.ownerA);
    const retry = await kit.module.useCases.recordExpense.execute(input, kit.ownerA);
    expect(first.ok && retry.ok && first.value.id === retry.value.id).toBe(true);
    expect(kit.bus.ofName('ExpenseRecorded')).toHaveLength(1);
  });
});

describe('expense categories', () => {
  it('seeds the defaults on first use and adds custom categories with unique keys', async () => {
    const kit = createPurchasingTestKit();
    const listed = await kit.module.queries.listExpenseCategories.execute({}, kit.ownerA);
    expect(listed.ok && listed.value.map((c) => c.key)).toEqual(
      expect.arrayContaining([
        'rent',
        'salaries',
        'utilities',
        'marketing',
        'transport',
        'software',
        'bank_charges',
        'misc',
      ]),
    );
    const created = await kit.module.useCases.createExpenseCategory.execute(
      { name: 'Repairs & Maintenance' },
      kit.ownerA,
    );
    expect(created.ok && created.value).toMatchObject({
      key: 'repairs_maintenance',
      isSystem: false,
    });
    const taken = await kit.module.useCases.createExpenseCategory.execute(
      { name: 'Rent again', key: 'rent' },
      kit.ownerA,
    );
    expect(!taken.ok && taken.error.code).toBe('PURCHASING_CATEGORY_KEY_TAKEN');
    const used = await kit.module.useCases.recordExpense.execute(
      {
        categoryKey: 'repairs_maintenance',
        description: 'AC service',
        amount: { amount: '50000', currency: 'INR' },
        method: 'cash',
      },
      kit.ownerA,
    );
    expect(used.ok).toBe(true);
  });
});

describe('recurring expenses job', () => {
  it('records each due occurrence once, anchored on the start date', async () => {
    const kit = createPurchasingTestKit({ now: '2026-01-15T06:30:00.000Z' });
    const created = await kit.module.useCases.createRecurringExpense.execute(
      {
        name: 'Shop rent',
        categoryKey: 'rent',
        description: 'Monthly shop rent',
        amount: { amount: '2500000', currency: 'INR' },
        method: 'bank_transfer',
        frequency: 'monthly',
        startOn: '2026-01-31',
        endOn: '2026-04-30',
      },
      kit.ownerA,
    );
    expect(created.ok && created.value).toMatchObject({
      nextRunOn: '2026-01-31',
      occurrencesRun: 0,
    });
    if (!created.ok) return;
    const early = await kit.module.jobs.runRecurringExpenses.execute({}, kit.service);
    expect(early.ok && early.value.runs).toHaveLength(0);
    kit.clock.set('2026-03-31T10:00:00.000Z');
    const run = await kit.module.jobs.runRecurringExpenses.execute({}, kit.service);
    expect(run.ok && run.value.runs.map((r) => r.occurrenceOn)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
    ]);
    expect(run.ok && run.value.runs[0]?.expense).toMatchObject({
      categoryKey: 'rent',
      at: '2026-01-30T18:30:00.000Z',
    });
    const again = await kit.module.jobs.runRecurringExpenses.execute({}, kit.service);
    expect(again.ok && again.value.runs).toHaveLength(0);
    const finalRun = await kit.module.jobs.runRecurringExpenses.execute(
      { asOf: '2026-12-31' },
      kit.service,
    );
    expect(finalRun.ok && finalRun.value.runs.map((r) => r.occurrenceOn)).toEqual(['2026-04-30']);
    expect(kit.bus.ofName('ExpenseRecorded')).toHaveLength(4);
    const listed = await kit.module.queries.listRecurringExpenses.execute({}, kit.ownerA);
    expect(listed.ok && listed.value[0]).toMatchObject({
      occurrencesRun: 4,
      nextRunOn: null,
      lastRunOn: '2026-04-30',
    });
  });

  it('skips paused templates and runs only as the service role', async () => {
    const kit = createPurchasingTestKit({ now: '2026-04-01T06:30:00.000Z' });
    const created = await kit.module.useCases.createRecurringExpense.execute(
      {
        name: 'Accounting software',
        categoryKey: 'software',
        description: 'Yearly licence',
        amount: { amount: '600000', currency: 'INR' },
        taxRateBasisPoints: 1800,
        method: 'card',
        frequency: 'yearly',
        startOn: '2026-04-01',
      },
      kit.ownerA,
    );
    if (!created.ok) throw new Error(created.error.toString());
    expect(created.value.totals.total.amount).toBe('708000');
    const paused = await kit.module.useCases.setRecurringExpenseActive.execute(
      { recurringExpenseId: created.value.id, expectedVersion: 1, isActive: false },
      kit.ownerA,
    );
    expect(paused.ok && paused.value).toMatchObject({ isActive: false, version: 2 });
    const none = await kit.module.jobs.runRecurringExpenses.execute({}, kit.service);
    expect(none.ok && none.value.runs).toHaveLength(0);
    const same = await kit.module.useCases.setRecurringExpenseActive.execute(
      { recurringExpenseId: created.value.id, expectedVersion: 2, isActive: false },
      kit.ownerA,
    );
    expect(same.ok && same.value.version).toBe(2);
    await kit.module.useCases.setRecurringExpenseActive.execute(
      { recurringExpenseId: created.value.id, expectedVersion: 2, isActive: true },
      kit.ownerA,
    );
    const ran = await kit.module.jobs.runRecurringExpenses.execute({}, kit.service);
    expect(ran.ok && ran.value.runs).toHaveLength(1);
    const member = await kit.module.jobs.runRecurringExpenses.execute({}, kit.ownerA);
    expect(!member.ok && member.error.code).toBe('FORBIDDEN');
    const missing = await kit.module.useCases.setRecurringExpenseActive.execute(
      { recurringExpenseId: kit.ids.next(), expectedVersion: 1, isActive: true },
      kit.ownerA,
    );
    expect(!missing.ok && missing.error.code).toBe('PURCHASING_RECURRING_NOT_FOUND');
  });
});

describe('payables reminders job', () => {
  it('announces due-soon and overdue bills once per stage', async () => {
    const kit = createPurchasingTestKit();
    const vendor = await kit.seedVendor({ paymentTermsDays: 5 });
    const bill = await kit.module.useCases.recordVendorBill.execute(
      {
        vendorId: vendor.id,
        billDate: '2026-04-10T00:00:00.000Z',
        lines: [
          {
            kind: 'expense',
            expenseCategoryKey: 'rent',
            description: 'Rent',
            amount: { amount: '100000', currency: 'INR' },
          },
        ],
      },
      kit.ownerA,
    );
    if (!bill.ok) throw new Error(bill.error.toString());
    const tooEarly = await kit.module.jobs.remindPayablesDue.execute(
      { asOf: '2026-04-11T00:00:00.000Z' },
      kit.service,
    );
    expect(tooEarly.ok && tooEarly.value).toHaveLength(0);
    const soon = await kit.module.jobs.remindPayablesDue.execute(
      { asOf: '2026-04-13T00:00:00.000Z' },
      kit.service,
    );
    expect(soon.ok && soon.value.map((r) => r.stage)).toEqual(['due_soon']);
    const repeat = await kit.module.jobs.remindPayablesDue.execute(
      { asOf: '2026-04-14T00:00:00.000Z' },
      kit.service,
    );
    expect(repeat.ok && repeat.value).toHaveLength(0);
    const overdue = await kit.module.jobs.remindPayablesDue.execute(
      { asOf: '2026-04-16T00:00:00.000Z' },
      kit.service,
    );
    expect(
      overdue.ok && overdue.value.map((r) => [r.stage, r.billNumber, r.outstanding.amount]),
    ).toEqual([['overdue', 'BILL/2026-27/0001', '100000']]);
    expect(kit.bus.ofName('VendorBillDue').map((e) => e.payload.overdue)).toEqual([false, true]);
    const member = await kit.module.jobs.remindPayablesDue.execute({}, kit.ownerA);
    expect(!member.ok && member.error.code).toBe('FORBIDDEN');
  });
});
