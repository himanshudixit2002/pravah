import { describe, expect, it } from 'vitest';
import { estimatedOnHand, isLow } from '../../domain/stock';
import { key } from '../../infrastructure/in-memory/database';
import { testUuid } from '../../infrastructure/testing/events';
import { WORLD_ORG, allSucceeded, createTestWorld } from '../../infrastructure/testing/world';

const PRODUCT = testUuid('dd', 7);
const BILL = testUuid('bi', 1);

describe('cost handlers', () => {
  it('record expenses net of GST input, bill expenses, purchases, COGS and prize cost', async () => {
    const w = createTestWorld();
    const reports = await w.deliver(
      w.events.expense(10_000, 1_800),
      w.events.vendorBill(
        BILL,
        [
          { kind: 'expense', taxable: 2_000 },
          { kind: 'inventory', taxable: 9_000 },
          { kind: 'asset', taxable: 50_000 },
        ],
        '2026-10-20T06:30:00.000Z',
      ),
      w.events.inventoryIssued(4_000, 'invoice'),
      w.events.inventoryIssued(700, 'prize'),
    );
    expect(allSucceeded(reports)).toBe(true);
    expect(w.db.dailyExpenses.get(key(WORLD_ORG, '2026-10-20'))?.measures).toEqual({
      expenses: 10_000n,
      expenseTax: 1_800n,
      billExpenses: 2_000n,
      purchases: 9_000n,
      cogs: 4_000n,
      promoCost: 700n,
    });
  });

  it('keep vendor bills and their payments for payables, in any order and once', async () => {
    const w = createTestWorld();
    const paid = w.events.vendorBillPaid(BILL, 3_000);
    const recorded = w.events.vendorBill(BILL, [{ kind: 'inventory', taxable: 10_000 }]);
    await w.deliver(paid, recorded);
    await w.redeliver(paid);
    expect(w.db.billFacts.get(BILL)).toMatchObject({
      paid: 3_000n,
      record: { total: 10_000n, dueDay: '2026-09-15' },
    });
  });
});

describe('stock handlers', () => {
  it('open a low-stock row and move its estimate with later adjustments and receipts', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.stockLow(PRODUCT, 2_000, 10_000, '2026-10-20T10:00:00.000Z'),
      w.events.stockAdjusted(PRODUCT, 1_000, '2026-10-20T11:00:00.000Z'),
      w.events.goodsReceived(PRODUCT, 5_000, '2026-10-21T09:00:00.000Z'),
    );
    const row = [...w.db.lowStock.values()][0];
    expect(row !== undefined && estimatedOnHand(row)).toBe(8_000n);
    expect(row !== undefined && isLow(row)).toBe(true);
  });

  it('ignore changes from before the snapshot and converge whichever arrives first', async () => {
    const forward = createTestWorld();
    const backward = createTestWorld();
    const snapshot = forward.events.stockLow(PRODUCT, 2_000, 10_000, '2026-10-20T10:00:00.000Z');
    const before = forward.events.stockAdjusted(PRODUCT, 4_000, '2026-10-20T09:00:00.000Z');
    const after = forward.events.goodsReceived(PRODUCT, 9_000, '2026-10-20T12:00:00.000Z');
    await forward.deliver(snapshot, before, after);
    await backward.deliver(after, before, snapshot);
    expect([...backward.db.lowStock.values()]).toEqual([...forward.db.lowStock.values()]);
    const row = [...forward.db.lowStock.values()][0];
    expect(row?.adjustmentScaled).toBe(9_000n);
    expect(row !== undefined && isLow(row)).toBe(false);
  });

  it('let a newer snapshot replace the row and an older one change nothing', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.stockLow(PRODUCT, 2_000, 10_000, '2026-10-20T10:00:00.000Z'),
      w.events.stockLow(PRODUCT, 0, 10_000, '2026-10-22T10:00:00.000Z'),
      w.events.stockLow(PRODUCT, 7_000, 10_000, '2026-10-19T10:00:00.000Z'),
    );
    expect([...w.db.lowStock.values()][0]).toMatchObject({
      onHandScaled: 0n,
      alertedAt: new Date('2026-10-22T10:00:00.000Z'),
    });
  });
});
