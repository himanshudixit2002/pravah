import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  BATCH_EARLY,
  LOCATION_MAIN,
  LOCATION_OTHER_ORG,
  LOCATION_WAREHOUSE,
  PRODUCT_TEA,
  VARIANT_PHONE,
  VARIANT_RICE,
  VARIANT_SERVICE,
  VARIANT_TEA,
} from '../domain/testing/fixtures';
import { createInventoryTestKit, type InventoryTestKit } from '../infrastructure/test-kit';

const INVOICE_1 = '44444444-0000-4000-8000-000000000001';
const INVOICE_2 = '44444444-0000-4000-8000-000000000002';
const RECEIPT_1 = '33333333-0000-4000-8000-000000000001';
const RECEIPT_2 = '33333333-0000-4000-8000-000000000002';

async function receive(
  kit: InventoryTestKit,
  lines: {
    variantId: string;
    quantity: string;
    unitCost?: string;
    batch?: { batchNumber: string; expiryDate?: string };
    serialNumbers?: string[];
  }[],
  reference = RECEIPT_1,
  locationId: string = LOCATION_MAIN,
) {
  const result = await kit.module.useCases.receiveStock.execute(
    {
      locationId,
      reference: { type: 'goods_receipt', id: reference },
      lines: lines.map((l) => ({
        variantId: l.variantId,
        quantity: l.quantity,
        ...(l.unitCost === undefined ? {} : { unitCost: { amount: l.unitCost, currency: 'INR' } }),
        ...(l.batch === undefined ? {} : { batch: l.batch }),
        ...(l.serialNumbers === undefined ? {} : { serialNumbers: l.serialNumbers }),
      })),
    },
    kit.context(),
  );
  if (!result.ok) throw new Error(result.error.toString());
  return result.value;
}

function issue(
  kit: InventoryTestKit,
  lines: {
    variantId?: string;
    productId?: string;
    quantity: string;
    batchId?: string;
    serialNumbers?: string[];
  }[],
  reference = INVOICE_1,
  extra: { allowNegative?: boolean | null; locationId?: string | null } = {},
  ctx = kit.context(),
) {
  return kit.module.useCases.issueStock.execute(
    { locationId: LOCATION_MAIN, reference: { type: 'invoice', id: reference }, lines, ...extra },
    ctx,
  );
}

async function setStrict(
  kit: InventoryTestKit,
  valuationMethod: 'fifo' | 'weighted_average' = 'weighted_average',
) {
  const saved = await kit.module.useCases.updateSettings.execute(
    { allowNegativeStock: false, valuationMethod, expectedVersion: 0 },
    kit.context(),
  );
  if (!saved.ok) throw new Error(saved.error.toString());
}

describe('ReceiveStock', () => {
  it('puts stock in at the receipt cost and is idempotent by receipt', async () => {
    const kit = createInventoryTestKit();
    const first = await receive(kit, [
      { variantId: VARIANT_TEA, quantity: '10', unitCost: '5000' },
    ]);
    expect(first.replayed).toBe(false);
    expect(first.totalCost).toEqual({ amount: '50000', currency: 'INR' });
    const again = await receive(kit, [
      { variantId: VARIANT_TEA, quantity: '10', unitCost: '5000' },
    ]);
    expect(again.replayed).toBe(true);
    const level = await kit.deps.stock.findLevel(
      kit.items.tea.organizationId,
      kit.items.tea.variantId,
      LOCATION_MAIN,
    );
    expect(level.ok && level.value).toMatchObject({
      onHand: 10000n,
      value: 50000n,
      averageCost: 5000n,
    });
    expect(kit.db.movements).toHaveLength(1);
    expect(kit.db.movements[0]).toMatchObject({
      type: 'purchase',
      quantity: 10000n,
      unitCost: 5000n,
      totalCost: 50000n,
    });
  });

  it('takes the catalog cost when none is given and skips untracked items', async () => {
    const kit = createInventoryTestKit();
    const result = await receive(kit, [
      { variantId: VARIANT_TEA, quantity: '2' },
      { variantId: VARIANT_SERVICE, quantity: '1' },
    ]);
    expect(result.lines.map((l) => [l.variantId, l.tracked, l.totalCost.amount])).toEqual([
      [VARIANT_TEA, true, '12000'],
      [VARIANT_SERVICE, false, '0'],
    ]);
  });

  it('creates batches and serials (inventory.advanced) and refuses duplicate serials', async () => {
    const kit = createInventoryTestKit();
    await receive(kit, [
      {
        variantId: VARIANT_PHONE,
        quantity: '2',
        unitCost: '700000',
        serialNumbers: ['IMEI-1', 'IMEI-2'],
      },
    ]);
    expect([...kit.db.serials.values()].map((s) => [s.serial, s.status])).toEqual([
      ['IMEI-1', 'in_stock'],
      ['IMEI-2', 'in_stock'],
    ]);
    const dup = await kit.module.useCases.receiveStock.execute(
      {
        locationId: LOCATION_MAIN,
        reference: { type: 'goods_receipt', id: RECEIPT_2 },
        lines: [{ variantId: VARIANT_PHONE, quantity: '1', serialNumbers: ['IMEI-1'] }],
      },
      kit.context(),
    );
    expect(!dup.ok && dup.error.code).toBe('INVENTORY_SERIAL_EXISTS');
    expect(kit.db.movements).toHaveLength(1);
    await receive(
      kit,
      [
        {
          variantId: VARIANT_TEA,
          quantity: '5',
          unitCost: '100',
          batch: { batchNumber: 'L1', expiryDate: '2026-06-30' },
        },
      ],
      RECEIPT_2,
    );
    expect([...kit.db.batches.values()].map((b) => [b.batchNumber, b.expiryDate])).toEqual([
      ['L1', '2026-06-30'],
    ]);
    kit.entitlements.deny('inventory.advanced');
    const denied = await kit.module.useCases.receiveStock.execute(
      {
        locationId: LOCATION_MAIN,
        reference: { type: 'goods_receipt', id: '33333333-0000-4000-8000-000000000003' },
        lines: [{ variantId: VARIANT_TEA, quantity: '1', batch: { batchNumber: 'L2' } }],
      },
      kit.context(),
    );
    expect(!denied.ok && denied.error.code).toBe('FEATURE_NOT_IN_PLAN');
  });

  it('checks permission, location, variant and currency', async () => {
    const kit = createInventoryTestKit();
    const lines = [{ variantId: VARIANT_TEA, quantity: '1' }];
    const forbidden = await kit.module.useCases.receiveStock.execute(
      { locationId: LOCATION_MAIN, reference: { type: 'goods_receipt', id: RECEIPT_1 }, lines },
      kit.context(['inventory.view']),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const opening = await kit.module.useCases.receiveStock.execute(
      { locationId: LOCATION_MAIN, reference: { type: 'opening', id: RECEIPT_1 }, lines },
      kit.context(['inventory.adjust']),
    );
    expect(opening.ok).toBe(true);
    const foreign = await kit.module.useCases.receiveStock.execute(
      { locationId: LOCATION_OTHER_ORG, reference: { type: 'opening', id: RECEIPT_2 }, lines },
      kit.context(),
    );
    expect(!foreign.ok && foreign.error.code).toBe('INVENTORY_LOCATION_NOT_FOUND');
    const unknown = await kit.module.useCases.receiveStock.execute(
      {
        locationId: LOCATION_MAIN,
        reference: { type: 'opening', id: RECEIPT_2 },
        lines: [{ variantId: '99999999-0000-4000-8000-0000000000aa', quantity: '1' }],
      },
      kit.context(),
    );
    expect(!unknown.ok && unknown.error.code).toBe('INVENTORY_VARIANT_NOT_FOUND');
    const usd = await kit.module.useCases.receiveStock.execute(
      {
        locationId: LOCATION_MAIN,
        reference: { type: 'opening', id: RECEIPT_2 },
        lines: [
          { variantId: VARIANT_TEA, quantity: '1', unitCost: { amount: '100', currency: 'USD' } },
        ],
      },
      kit.context(),
    );
    expect(!usd.ok && usd.error.code).toBe('VALIDATION_FAILED');
    const invalid = await kit.module.useCases.receiveStock.execute(
      {
        locationId: LOCATION_MAIN,
        reference: { type: 'opening', id: RECEIPT_2 },
        lines: [{ variantId: VARIANT_TEA, productId: PRODUCT_TEA, quantity: '1' }],
      },
      kit.context(),
    );
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('IssueStock', () => {
  it('issues at the weighted average, publishes InventoryIssued once and replays without effect', async () => {
    const kit = createInventoryTestKit();
    await receive(kit, [{ variantId: VARIANT_TEA, quantity: '10', unitCost: '1000' }]);
    await receive(kit, [{ variantId: VARIANT_TEA, quantity: '10', unitCost: '2000' }], RECEIPT_2);
    const result = await issue(kit, [{ variantId: VARIANT_TEA, quantity: '4' }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.lines[0]).toMatchObject({
      unitCost: { amount: '1500' },
      totalCost: { amount: '6000' },
    });
    const issued = kit.bus.ofName('InventoryIssued');
    expect(issued).toHaveLength(1);
    expect(issued[0]?.payload).toMatchObject({
      sourceType: 'invoice',
      sourceId: INVOICE_1,
      totalCost: { amount: '6000' },
    });
    const replay = await issue(kit, [{ variantId: VARIANT_TEA, quantity: '4' }]);
    expect(replay.ok && replay.value.replayed).toBe(true);
    expect(replay.ok && replay.value.totalCost.amount).toBe('6000');
    expect(kit.bus.ofName('InventoryIssued')).toHaveLength(1);
    expect(kit.db.movements.filter((m) => m.type === 'sale')).toHaveLength(1);
  });

  it('costs FIFO from the oldest receipt', async () => {
    const kit = createInventoryTestKit();
    await setStrict(kit, 'fifo');
    await receive(kit, [{ variantId: VARIANT_TEA, quantity: '5', unitCost: '1000' }]);
    await receive(kit, [{ variantId: VARIANT_TEA, quantity: '5', unitCost: '2000' }], RECEIPT_2);
    const result = await issue(kit, [{ variantId: VARIANT_TEA, quantity: '7' }]);
    expect(result.ok && result.value.totalCost.amount).toBe(String(5 * 1000 + 2 * 2000));
  });

  it('refuses the last unit twice when negative stock is not allowed', async () => {
    const kit = createInventoryTestKit();
    await setStrict(kit);
    await receive(kit, [{ variantId: VARIANT_TEA, quantity: '1', unitCost: '1000' }]);
    expect((await issue(kit, [{ variantId: VARIANT_TEA, quantity: '1' }], INVOICE_1)).ok).toBe(
      true,
    );
    const second = await issue(kit, [{ variantId: VARIANT_TEA, quantity: '1' }], INVOICE_2);
    expect(!second.ok && second.error.code).toBe('INSUFFICIENT_STOCK');
    expect(kit.db.movements.filter((m) => m.type === 'sale')).toHaveLength(1);
  });

  it('goes negative where allowed, and a caller can only tighten the policy', async () => {
    const kit = createInventoryTestKit();
    await receive(kit, [{ variantId: VARIANT_TEA, quantity: '1', unitCost: '1000' }]);
    const strictCall = await issue(kit, [{ variantId: VARIANT_TEA, quantity: '3' }], INVOICE_1, {
      allowNegative: false,
    });
    expect(!strictCall.ok && strictCall.error.code).toBe('INSUFFICIENT_STOCK');
    const oversold = await issue(kit, [{ variantId: VARIANT_TEA, quantity: '3' }], INVOICE_2);
    expect(oversold.ok && oversold.value.totalCost.amount).toBe('3000');
    const level = await kit.deps.stock.findLevel(
      kit.items.tea.organizationId,
      VARIANT_TEA,
      LOCATION_MAIN,
    );
    expect(level.ok && level.value?.onHand).toBe(-2000n);
  });

  it('skips untracked items, resolves products to their default variant and rolls back on failure', async () => {
    const kit = createInventoryTestKit();
    await setStrict(kit);
    await receive(kit, [{ variantId: VARIANT_TEA, quantity: '5', unitCost: '1000' }]);
    const mixed = await issue(kit, [
      { productId: PRODUCT_TEA, quantity: '2' },
      { variantId: VARIANT_SERVICE, quantity: '1' },
    ]);
    expect(mixed.ok && mixed.value.lines.map((l) => [l.variantId, l.tracked])).toEqual([
      [VARIANT_TEA, true],
      [VARIANT_SERVICE, false],
    ]);
    const partial = await issue(
      kit,
      [
        { variantId: VARIANT_TEA, quantity: '1' },
        { variantId: VARIANT_RICE, quantity: '1' },
      ],
      INVOICE_2,
    );
    expect(!partial.ok && partial.error.code).toBe('INSUFFICIENT_STOCK');
    const tea = await kit.deps.stock.findLevel(
      kit.items.tea.organizationId,
      VARIANT_TEA,
      LOCATION_MAIN,
    );
    expect(tea.ok && tea.value?.onHand).toBe(3000n);
  });

  it('picks batches first-expired-first-out and issues serial numbers', async () => {
    const kit = createInventoryTestKit();
    await receive(kit, [
      {
        variantId: VARIANT_TEA,
        quantity: '3',
        unitCost: '1000',
        batch: { batchNumber: 'LATE', expiryDate: '2026-12-31' },
      },
      {
        variantId: VARIANT_TEA,
        quantity: '2',
        unitCost: '1000',
        batch: { batchNumber: 'EARLY', expiryDate: '2026-05-31' },
      },
    ]);
    const result = await issue(kit, [{ variantId: VARIANT_TEA, quantity: '3' }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const numbers = result.value.lines[0]?.allocations.map((a) => [
      a.batchId === null ? null : kit.db.batches.get(asId<'BatchId'>(a.batchId))?.batchNumber,
      a.quantity,
    ]);
    expect(numbers).toEqual([
      ['EARLY', '2'],
      ['LATE', '1'],
    ]);
    await receive(
      kit,
      [{ variantId: VARIANT_PHONE, quantity: '2', unitCost: '1000', serialNumbers: ['S1', 'S2'] }],
      RECEIPT_2,
    );
    const phone = await issue(
      kit,
      [{ variantId: VARIANT_PHONE, quantity: '1', serialNumbers: ['S2'] }],
      INVOICE_2,
    );
    expect(phone.ok).toBe(true);
    expect([...kit.db.serials.values()].find((s) => s.serial === 'S2')?.status).toBe('sold');
    const wrongBatch = await issue(
      kit,
      [{ variantId: VARIANT_TEA, quantity: '1', batchId: BATCH_EARLY }],
      '44444444-0000-4000-8000-000000000003',
    );
    expect(!wrongBatch.ok && wrongBatch.error.code).toBe('INVENTORY_BATCH_NOT_FOUND');
  });

  it('opens a low-stock alert once and clears it on replenishment', async () => {
    const kit = createInventoryTestKit();
    kit.variants.update(VARIANT_TEA, { reorderLevel: 5000n });
    await receive(kit, [{ variantId: VARIANT_TEA, quantity: '10', unitCost: '1000' }]);
    await issue(kit, [{ variantId: VARIANT_TEA, quantity: '6' }], INVOICE_1);
    await issue(kit, [{ variantId: VARIANT_TEA, quantity: '1' }], INVOICE_2);
    expect(kit.bus.ofName('StockLow')).toHaveLength(1);
    expect(kit.bus.ofName('StockLow')[0]?.payload).toMatchObject({
      quantityOnHand: { scaled: '4000' },
      reorderLevel: { scaled: '5000' },
    });
    await receive(kit, [{ variantId: VARIANT_TEA, quantity: '10', unitCost: '1000' }], RECEIPT_2);
    expect(kit.db.alerts.filter((a) => a.clearedAt === null)).toHaveLength(0);
    await issue(
      kit,
      [{ variantId: VARIANT_TEA, quantity: '10' }],
      '44444444-0000-4000-8000-000000000003',
    );
    expect(kit.bus.ofName('StockLow')).toHaveLength(2);
  });

  it('enforces permissions and branch scope', async () => {
    const kit = createInventoryTestKit();
    const viewer = await issue(
      kit,
      [{ variantId: VARIANT_TEA, quantity: '1' }],
      INVOICE_1,
      {},
      kit.context(['inventory.view']),
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    const cashier = kit.context(['pos.use'], [LOCATION_MAIN]);
    expect(
      (await issue(kit, [{ variantId: VARIANT_TEA, quantity: '1' }], INVOICE_1, {}, cashier)).ok,
    ).toBe(true);
    const elsewhere = await issue(
      kit,
      [{ variantId: VARIANT_TEA, quantity: '1' }],
      INVOICE_2,
      { locationId: LOCATION_WAREHOUSE },
      cashier,
    );
    expect(!elsewhere.ok && elsewhere.error.code).toBe('FORBIDDEN');
    const unnamed = await issue(
      kit,
      [{ variantId: VARIANT_TEA, quantity: '1' }],
      INVOICE_2,
      { locationId: null },
      cashier,
    );
    expect(!unnamed.ok && unnamed.error.code).toBe('FORBIDDEN');
    const owner = await issue(kit, [{ variantId: VARIANT_TEA, quantity: '1' }], INVOICE_2, {
      locationId: null,
    });
    expect(owner.ok && owner.value.locationId).toBe(LOCATION_MAIN);
    const prize = await kit.module.useCases.issueStock.execute(
      {
        reference: { type: 'prize', id: INVOICE_2 },
        lines: [{ variantId: VARIANT_TEA, quantity: '1' }],
      },
      kit.context(['invoice.issue']),
    );
    expect(!prize.ok && prize.error.code).toBe('FORBIDDEN');
    const anonymous = await kit.module.useCases.issueStock.execute(
      { reference: { type: 'invoice', id: INVOICE_2 }, lines: [] },
      kit.context(),
    );
    expect(!anonymous.ok && anonymous.error.code).toBe('VALIDATION_FAILED');
  });
});
