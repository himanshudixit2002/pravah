import { describe, expect, it } from 'vitest';
import { createPurchasingTestKit } from '../infrastructure/test-kit';

describe('vendor list', () => {
  it('pages by name with a unique tiebreaker and searches several fields', async () => {
    const kit = createPurchasingTestKit();
    for (const name of ['Delta Foods', 'alpha Agencies', 'Charlie Mart', 'Bravo Wholesale']) {
      await kit.seedVendor({ name, email: `${name.split(' ')[0]?.toLowerCase()}@example.com` });
    }
    const first = await kit.module.queries.listVendors.execute({ limit: 2 }, kit.ownerA);
    expect(first.ok && first.value.items.map((v) => v.name)).toEqual([
      'alpha Agencies',
      'Bravo Wholesale',
    ]);
    const cursor = first.ok ? first.value.nextCursor : null;
    expect(cursor).not.toBeNull();
    const second = await kit.module.queries.listVendors.execute({ limit: 2, cursor }, kit.ownerA);
    expect(second.ok && second.value.items.map((v) => v.name)).toEqual([
      'Charlie Mart',
      'Delta Foods',
    ]);
    expect(second.ok && second.value.nextCursor).toBeNull();
    const search = await kit.module.queries.listVendors.execute({ search: 'CHARLIE@' }, kit.ownerA);
    expect(search.ok && search.value.items.map((v) => v.name)).toEqual(['Charlie Mart']);
    const other = await kit.module.queries.listVendors.execute({}, kit.ownerB);
    expect(other.ok && other.value.items).toHaveLength(0);
  });

  it('hides archived vendors unless asked', async () => {
    const kit = createPurchasingTestKit();
    const vendor = await kit.seedVendor({ name: 'Old Supplier' });
    await kit.module.useCases.archiveVendor.execute(
      { vendorId: vendor.id, expectedVersion: 1 },
      kit.ownerA,
    );
    const live = await kit.module.queries.listVendors.execute({}, kit.ownerA);
    expect(live.ok && live.value.items).toHaveLength(0);
    const all = await kit.module.queries.listVendors.execute({ includeArchived: true }, kit.ownerA);
    expect(all.ok && all.value.items).toHaveLength(1);
  });
});

describe('document lists and payables', () => {
  async function setup() {
    const kit = createPurchasingTestKit();
    const vendor = await kit.seedVendor({ name: 'Alpha Supplies', paymentTermsDays: 10 });
    const other = await kit.seedVendor({ name: 'Beta Traders', paymentTermsDays: 30 });
    const tea = kit.seedProduct();
    const bill = async (vendorId: string, billDate: string, amount: string) => {
      const recorded = await kit.module.useCases.recordVendorBill.execute(
        {
          vendorId,
          billDate,
          lines: [
            {
              kind: 'expense',
              expenseCategoryKey: 'rent',
              description: 'Rent',
              amount: { amount, currency: 'INR' },
            },
          ],
        },
        kit.ownerA,
      );
      if (!recorded.ok) throw new Error(recorded.error.toString());
      return recorded.value;
    };
    return { kit, vendor, other, tea, bill };
  }

  it('lists purchase orders and receipts newest first with filters', async () => {
    const { kit, vendor, tea } = await setup();
    const order = await kit.module.useCases.createPurchaseOrder.execute(
      { vendorId: vendor.id, lines: [{ variantId: tea.variantId, quantity: '2' }] },
      kit.ownerA,
    );
    if (!order.ok) throw new Error('order');
    kit.clock.advance(60_000);
    await kit.module.useCases.createPurchaseOrder.execute(
      { vendorId: vendor.id, lines: [{ variantId: tea.variantId, quantity: '1' }] },
      kit.ownerA,
    );
    await kit.module.useCases.sendPurchaseOrder.execute(
      { purchaseOrderId: order.value.id, expectedVersion: 1 },
      kit.ownerA,
    );
    const drafts = await kit.module.queries.listPurchaseOrders.execute(
      { statuses: ['draft'] },
      kit.ownerA,
    );
    expect(drafts.ok && drafts.value.items.map((o) => o.number)).toEqual(['PO/2026-27/0002']);
    const all = await kit.module.queries.listPurchaseOrders.execute(
      { vendorId: vendor.id },
      kit.ownerA,
    );
    expect(all.ok && all.value.items.map((o) => o.number)).toEqual([
      'PO/2026-27/0002',
      'PO/2026-27/0001',
    ]);
    await kit.module.useCases.receiveGoods.execute(
      {
        purchaseOrderId: order.value.id,
        lines: [{ purchaseOrderLineId: order.value.lines[0]?.id ?? '', quantity: '1' }],
      },
      kit.ownerA,
    );
    const receipts = await kit.module.queries.listGoodsReceipts.execute(
      { purchaseOrderId: order.value.id },
      kit.ownerA,
    );
    expect(receipts.ok && receipts.value.items.map((r) => r.number)).toEqual(['GRN/2026-27/0001']);
    const missing = await kit.module.queries.getGoodsReceipt.execute(
      { receiptId: vendor.id },
      kit.ownerA,
    );
    expect(!missing.ok && missing.error.code).toBe('PURCHASING_RECEIPT_NOT_FOUND');
  });

  it('filters bills by status, vendor and due state and summarises payables with aging', async () => {
    const { kit, vendor, other, bill } = await setup();
    const overdue = await bill(vendor.id, '2026-03-01T00:00:00.000Z', '100000');
    const dueSoon = await bill(vendor.id, '2026-04-05T00:00:00.000Z', '50000');
    const later = await bill(other.id, '2026-04-09T00:00:00.000Z', '30000');
    await kit.module.useCases.recordVendorPayment.execute(
      {
        vendorId: vendor.id,
        method: 'upi',
        allocations: [{ billId: overdue.id, amount: { amount: '40000', currency: 'INR' } }],
      },
      kit.ownerA,
    );
    const overdueList = await kit.module.queries.listBills.execute({ due: 'overdue' }, kit.ownerA);
    expect(overdueList.ok && overdueList.value.items.map((b) => b.id)).toEqual([overdue.id]);
    expect(overdueList.ok && overdueList.value.items[0]).toMatchObject({
      isOverdue: true,
      status: 'partially_paid',
    });
    const soonList = await kit.module.queries.listBills.execute(
      { due: 'due_soon', dueSoonDays: 7 },
      kit.ownerA,
    );
    expect(soonList.ok && soonList.value.items.map((b) => b.id)).toEqual([dueSoon.id]);
    const byVendor = await kit.module.queries.listBills.execute(
      { vendorId: other.id, statuses: ['recorded'] },
      kit.ownerA,
    );
    expect(byVendor.ok && byVendor.value.items.map((b) => b.id)).toEqual([later.id]);
    const summary = await kit.module.queries.getPayablesSummary.execute({}, kit.ownerA);
    expect(summary.ok).toBe(true);
    if (!summary.ok) return;
    expect(summary.value).toMatchObject({
      openBillCount: 3,
      overdueBillCount: 1,
      outstanding: { amount: '140000' },
      overdue: { amount: '60000' },
      dueSoon: { amount: '50000' },
    });
    expect(summary.value.aging.days_1_30.amount).toBe('60000');
    expect(summary.value.aging.current.amount).toBe('80000');
    expect(summary.value.vendors.map((v) => [v.vendorName, v.outstanding.amount])).toEqual([
      ['Alpha Supplies', '110000'],
      ['Beta Traders', '30000'],
    ]);
    const payments = await kit.module.queries.listVendorPayments.execute(
      { billId: overdue.id },
      kit.ownerA,
    );
    expect(payments.ok && payments.value.items.map((p) => p.amount.amount)).toEqual(['40000']);
    const notes = await kit.module.queries.listDebitNotes.execute(
      { vendorId: vendor.id },
      kit.ownerA,
    );
    expect(notes.ok && notes.value.items).toHaveLength(0);
    const accountant = kit.context({ permissions: ['ledger.view'] });
    expect((await kit.module.queries.getBill.execute({ billId: later.id }, accountant)).ok).toBe(
      true,
    );
    const missing = await kit.module.queries.getBill.execute({ billId: vendor.id }, kit.ownerA);
    expect(!missing.ok && missing.error.code).toBe('PURCHASING_BILL_NOT_FOUND');
  });

  it('lists expenses by category and period and totals them per category', async () => {
    const { kit } = await setup();
    const record = async (categoryKey: string, amount: string, at: string) => {
      const recorded = await kit.module.useCases.recordExpense.execute(
        {
          categoryKey,
          description: categoryKey,
          amount: { amount, currency: 'INR' },
          method: 'cash',
          at,
        },
        kit.ownerA,
      );
      if (!recorded.ok) throw new Error(recorded.error.toString());
    };
    await record('rent', '2000000', '2026-04-01T05:00:00.000Z');
    await record('utilities', '300000', '2026-04-03T05:00:00.000Z');
    await record('utilities', '200000', '2026-04-05T05:00:00.000Z');
    await record('utilities', '900000', '2026-05-02T05:00:00.000Z');
    const april = { from: '2026-04-01T00:00:00.000Z', to: '2026-05-01T00:00:00.000Z' };
    const listed = await kit.module.queries.listExpenses.execute(
      { categoryKey: 'utilities', ...april },
      kit.ownerA,
    );
    expect(listed.ok && listed.value.items.map((e) => e.totals.total.amount)).toEqual([
      '200000',
      '300000',
    ]);
    const summary = await kit.module.queries.getExpenseSummary.execute(april, kit.ownerA);
    expect(
      summary.ok && summary.value.categories.map((c) => [c.categoryKey, c.count, c.total.amount]),
    ).toEqual([
      ['rent', 1, '2000000'],
      ['utilities', 2, '500000'],
    ]);
    const backwards = await kit.module.queries.getExpenseSummary.execute(
      { from: april.to, to: april.from },
      kit.ownerA,
    );
    expect(!backwards.ok && backwards.error.code).toBe('VALIDATION_FAILED');
    const buyer = kit.context({ permissions: ['purchase.manage'] });
    const forbidden = await kit.module.queries.listExpenses.execute({}, buyer);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
  });
});
