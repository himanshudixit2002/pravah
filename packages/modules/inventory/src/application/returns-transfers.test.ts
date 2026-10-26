import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  FIXTURE_ORG,
  LOCATION_MAIN,
  LOCATION_WAREHOUSE,
  VARIANT_PHONE,
  VARIANT_RICE,
  VARIANT_TEA,
} from '../domain/testing/fixtures';
import { createInventoryTestKit, type InventoryTestKit } from '../infrastructure/test-kit';

const INVOICE = '44444444-0000-4000-8000-000000000001';
const CREDIT_NOTE = '45454545-0000-4000-8000-000000000001';

async function stock(
  kit: InventoryTestKit,
  lines: {
    variantId: string;
    quantity: string;
    unitCost: string;
    serialNumbers?: string[];
    batch?: { batchNumber: string };
  }[],
  locationId: string = LOCATION_MAIN,
) {
  const result = await kit.module.useCases.receiveStock.execute(
    {
      locationId,
      reference: { type: 'opening', id: kit.ids.next() },
      lines: lines.map(({ unitCost, ...l }) => ({
        ...l,
        unitCost: { amount: unitCost, currency: 'INR' },
      })),
    },
    kit.context(),
  );
  if (!result.ok) throw new Error(result.error.toString());
}

const level = async (
  kit: InventoryTestKit,
  variantId: string,
  locationId: string = LOCATION_MAIN,
) => {
  const found = await kit.deps.stock.findLevel(
    FIXTURE_ORG,
    asId<'VariantId'>(variantId),
    asId<'BranchId'>(locationId),
  );
  return found.ok ? found.value : null;
};

describe('ReturnStock', () => {
  async function sold(kit: InventoryTestKit) {
    await stock(kit, [{ variantId: VARIANT_TEA, quantity: '3', unitCost: '1000' }]);
    await stock(kit, [{ variantId: VARIANT_TEA, quantity: '3', unitCost: '2000' }]);
    const sale = await kit.module.useCases.issueStock.execute(
      {
        locationId: LOCATION_MAIN,
        reference: { type: 'invoice', id: INVOICE },
        lines: [{ variantId: VARIANT_TEA, quantity: '4' }],
      },
      kit.context(),
    );
    if (!sale.ok) throw new Error(sale.error.toString());
    return sale.value;
  }

  it('returns part of a sale at its original cost, then the rest on void, never more', async () => {
    const kit = createInventoryTestKit();
    const sale = await sold(kit);
    expect(sale.totalCost.amount).toBe('6000');
    const credit = await kit.module.useCases.returnStock.execute(
      {
        reference: { type: 'credit_note', id: CREDIT_NOTE },
        original: { type: 'invoice', id: INVOICE },
        lines: [{ variantId: VARIANT_TEA, quantity: '1' }],
      },
      kit.context(['invoice.void']),
    );
    expect(credit.ok && credit.value.totalCost.amount).toBe('1500');
    expect(kit.bus.ofName('InventoryReturned')[0]?.payload).toMatchObject({
      sourceType: 'credit_note',
      originalSourceId: INVOICE,
      totalCost: { amount: '1500' },
    });
    const tooMuch = await kit.module.useCases.returnStock.execute(
      {
        reference: { type: 'invoice_void', id: INVOICE },
        original: { type: 'invoice', id: INVOICE },
        lines: [{ variantId: VARIANT_TEA, quantity: '4' }],
      },
      kit.context(),
    );
    expect(!tooMuch.ok && tooMuch.error.code).toBe('INVENTORY_RETURN_EXCEEDS_ISSUE');
    const voided = await kit.module.useCases.returnStock.execute(
      {
        reference: { type: 'invoice_void', id: INVOICE },
        original: { type: 'invoice', id: INVOICE },
      },
      kit.context(),
    );
    expect(voided.ok && voided.value.lines.map((l) => [l.quantity, l.totalCost.amount])).toEqual([
      ['3', '4500'],
    ]);
    expect((await level(kit, VARIANT_TEA))?.onHand).toBe(6000n);
    const replay = await kit.module.useCases.returnStock.execute(
      {
        reference: { type: 'invoice_void', id: INVOICE },
        original: { type: 'invoice', id: INVOICE },
      },
      kit.context(),
    );
    expect(replay.ok && replay.value.replayed).toBe(true);
    expect(kit.bus.ofName('InventoryReturned')).toHaveLength(2);
  });

  it('can send returns to another branch, brings serials back and refuses mismatched references', async () => {
    const kit = createInventoryTestKit();
    await stock(kit, [
      { variantId: VARIANT_PHONE, quantity: '1', unitCost: '50000', serialNumbers: ['P-1'] },
    ]);
    await kit.module.useCases.issueStock.execute(
      {
        locationId: LOCATION_MAIN,
        reference: { type: 'invoice', id: INVOICE },
        lines: [{ variantId: VARIANT_PHONE, quantity: '1', serialNumbers: ['P-1'] }],
      },
      kit.context(),
    );
    const back = await kit.module.useCases.returnStock.execute(
      {
        locationId: LOCATION_WAREHOUSE,
        reference: { type: 'credit_note', id: CREDIT_NOTE },
        original: { type: 'invoice', id: INVOICE },
        lines: [{ variantId: VARIANT_PHONE, quantity: '1', serialNumbers: ['P-1'] }],
      },
      kit.context(),
    );
    expect(back.ok && back.value.lines[0]?.locationId).toBe(LOCATION_WAREHOUSE);
    expect([...kit.db.serials.values()][0]).toMatchObject({
      status: 'returned',
      locationId: LOCATION_WAREHOUSE,
    });
    const mismatch = await kit.module.useCases.returnStock.execute(
      {
        reference: { type: 'order_return', id: CREDIT_NOTE },
        original: { type: 'invoice', id: INVOICE },
      },
      kit.context(),
    );
    expect(!mismatch.ok && mismatch.error.code).toBe('VALIDATION_FAILED');
    const nothing = await kit.module.useCases.returnStock.execute(
      {
        reference: { type: 'invoice_void', id: CREDIT_NOTE },
        original: { type: 'invoice', id: CREDIT_NOTE },
      },
      kit.context(),
    );
    expect(nothing.ok && nothing.value.lines).toEqual([]);
  });
});

describe('Transfers', () => {
  interface DraftLine {
    variantId: string;
    quantity: string;
    batchId?: string;
    serialNumbers?: string[];
  }
  async function draft(
    kit: InventoryTestKit,
    lines: DraftLine[] = [
      { variantId: VARIANT_TEA, quantity: '4' },
      { variantId: VARIANT_PHONE, quantity: '2', serialNumbers: ['S1', 'S2'] },
    ],
  ) {
    const created = await kit.module.useCases.createTransfer.execute(
      { fromLocationId: LOCATION_MAIN, toLocationId: LOCATION_WAREHOUSE, lines, notes: 'Restock' },
      kit.context(['inventory.transfer']),
    );
    if (!created.ok) throw new Error(created.error.toString());
    return created.value;
  }

  it('numbers drafts, dispatches at cost with incoming stock, receives in parts and completes', async () => {
    const kit = createInventoryTestKit();
    await stock(kit, [
      { variantId: VARIANT_TEA, quantity: '10', unitCost: '1000' },
      { variantId: VARIANT_PHONE, quantity: '2', unitCost: '50000', serialNumbers: ['S1', 'S2'] },
    ]);
    const created = await draft(kit);
    expect(created).toMatchObject({ number: 'TRF/2026-27/0001', status: 'draft', version: 1 });
    expect((await draft(kit)).number).toBe('TRF/2026-27/0002');
    const sent = await kit.module.useCases.dispatchTransfer.execute(
      { transferId: created.id, expectedVersion: 1 },
      kit.context(),
    );
    expect(sent.ok && sent.value).toMatchObject({ status: 'dispatched', version: 2 });
    expect(sent.ok && sent.value.lines[0]?.value.amount).toBe('4000');
    expect((await level(kit, VARIANT_TEA))?.onHand).toBe(6000n);
    expect((await level(kit, VARIANT_TEA, LOCATION_WAREHOUSE))?.incoming).toBe(4000n);
    expect([...kit.db.serials.values()].map((s) => s.status)).toEqual([
      'transferred',
      'transferred',
    ]);
    const lineId = sent.ok
      ? (sent.value.lines.find((l) => l.variantId === VARIANT_TEA)?.id ?? '')
      : '';
    const part = await kit.module.useCases.receiveTransfer.execute(
      {
        transferId: created.id,
        receiptId: '12121212-0000-4000-8000-000000000001',
        lines: [{ lineId, quantity: '3' }],
      },
      kit.context(),
    );
    expect(part.ok && part.value).toMatchObject({
      status: 'dispatched',
      isPartiallyReceived: true,
    });
    const retry = await kit.module.useCases.receiveTransfer.execute(
      {
        transferId: created.id,
        receiptId: '12121212-0000-4000-8000-000000000001',
        lines: [{ lineId, quantity: '3' }],
      },
      kit.context(),
    );
    expect(retry.ok && retry.value.version).toBe(part.ok ? part.value.version : -1);
    expect(await level(kit, VARIANT_TEA, LOCATION_WAREHOUSE)).toMatchObject({
      onHand: 3000n,
      incoming: 1000n,
      value: 3000n,
    });
    const rest = await kit.module.useCases.receiveTransfer.execute(
      { transferId: created.id, receiptId: '12121212-0000-4000-8000-000000000002' },
      kit.context(),
    );
    expect(rest.ok && rest.value.status).toBe('received');
    expect(await level(kit, VARIANT_TEA, LOCATION_WAREHOUSE)).toMatchObject({
      onHand: 4000n,
      incoming: 0n,
      value: 4000n,
    });
    expect([...kit.db.serials.values()].map((s) => [s.status, s.locationId])).toEqual([
      ['in_stock', LOCATION_WAREHOUSE],
      ['in_stock', LOCATION_WAREHOUSE],
    ]);
    const over = await kit.module.useCases.cancelTransfer.execute(
      { transferId: created.id },
      kit.context(),
    );
    expect(!over.ok && over.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('cancels drafts and recalls in-transit units, and refuses stale versions and over-receipt', async () => {
    const kit = createInventoryTestKit();
    await stock(kit, [{ variantId: VARIANT_TEA, quantity: '10', unitCost: '1000' }]);
    const created = await draft(kit, [{ variantId: VARIANT_TEA, quantity: '4' }]);
    const stale = await kit.module.useCases.dispatchTransfer.execute(
      { transferId: created.id, expectedVersion: 9 },
      kit.context(),
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    await kit.module.useCases.dispatchTransfer.execute({ transferId: created.id }, kit.context());
    const lineId = await kit.deps.transfers.findById(
      FIXTURE_ORG,
      asId<'StockTransferId'>(created.id),
    );
    const id = lineId.ok ? (lineId.value?.lines[0]?.id ?? '') : '';
    const over = await kit.module.useCases.receiveTransfer.execute(
      { transferId: created.id, receiptId: kit.ids.next(), lines: [{ lineId: id, quantity: '5' }] },
      kit.context(),
    );
    expect(!over.ok && over.error.code).toBe('INVENTORY_TRANSFER_OVER_RECEIPT');
    await kit.module.useCases.receiveTransfer.execute(
      { transferId: created.id, receiptId: kit.ids.next(), lines: [{ lineId: id, quantity: '1' }] },
      kit.context(),
    );
    const cancelled = await kit.module.useCases.cancelTransfer.execute(
      { transferId: created.id, reason: 'Truck broke down' },
      kit.context(),
    );
    expect(cancelled.ok && cancelled.value).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Truck broke down',
    });
    expect(await level(kit, VARIANT_TEA)).toMatchObject({ onHand: 9000n, value: 9000n });
    expect(await level(kit, VARIANT_TEA, LOCATION_WAREHOUSE)).toMatchObject({
      onHand: 1000n,
      incoming: 0n,
    });
    const second = await draft(kit, [{ variantId: VARIANT_TEA, quantity: '1' }]);
    const dropped = await kit.module.useCases.cancelTransfer.execute(
      { transferId: second.id },
      kit.context(),
    );
    expect(dropped.ok && dropped.value.status).toBe('cancelled');
  });

  it('gates on permission, plan, branch, tracking and refuses the same location', async () => {
    const kit = createInventoryTestKit();
    const lines = [{ variantId: VARIANT_TEA, quantity: '1' }];
    const forbidden = await kit.module.useCases.createTransfer.execute(
      { fromLocationId: LOCATION_MAIN, toLocationId: LOCATION_WAREHOUSE, lines },
      kit.context(['inventory.adjust']),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const same = await kit.module.useCases.createTransfer.execute(
      { fromLocationId: LOCATION_MAIN, toLocationId: LOCATION_MAIN, lines },
      kit.context(),
    );
    expect(!same.ok && same.error.code).toBe('INVENTORY_TRANSFER_SAME_LOCATION');
    const scoped = await kit.module.useCases.createTransfer.execute(
      { fromLocationId: LOCATION_WAREHOUSE, toLocationId: LOCATION_MAIN, lines },
      kit.context(['inventory.transfer'], [LOCATION_MAIN]),
    );
    expect(!scoped.ok && scoped.error.code).toBe('FORBIDDEN');
    const untracked = await kit.module.useCases.createTransfer.execute(
      {
        fromLocationId: LOCATION_MAIN,
        toLocationId: LOCATION_WAREHOUSE,
        lines: [{ variantId: kit.items.service.variantId, quantity: '1' }],
      },
      kit.context(),
    );
    expect(!untracked.ok && untracked.error.code).toBe('INVENTORY_NOT_TRACKED');
    await kit.module.useCases.updateSettings.execute(
      { allowNegativeStock: false, expectedVersion: 0 },
      kit.context(),
    );
    const empty = await draft(kit, [{ variantId: VARIANT_RICE, quantity: '1' }]);
    const short = await kit.module.useCases.dispatchTransfer.execute(
      { transferId: empty.id },
      kit.context(),
    );
    expect(!short.ok && short.error.code).toBe('INSUFFICIENT_STOCK');
    const idempotent = await kit.module.useCases.createTransfer.execute(
      {
        transferId: empty.id,
        fromLocationId: LOCATION_MAIN,
        toLocationId: LOCATION_WAREHOUSE,
        lines,
      },
      kit.context(),
    );
    expect(idempotent.ok && idempotent.value.number).toBe(empty.number);
    kit.entitlements.deny('inventory.full');
    const plan = await kit.module.useCases.createTransfer.execute(
      { fromLocationId: LOCATION_MAIN, toLocationId: LOCATION_WAREHOUSE, lines },
      kit.context(),
    );
    expect(!plan.ok && plan.error.code).toBe('FEATURE_NOT_IN_PLAN');
    const missing = await kit.module.useCases.dispatchTransfer.execute(
      { transferId: kit.ids.next() },
      kit.context(),
    );
    expect(!missing.ok && missing.error.code).toBe('FEATURE_NOT_IN_PLAN');
  });

  it('moves one batch per line and leaves expired-blind FEFO out of transfers', async () => {
    const kit = createInventoryTestKit();
    await kit.module.useCases.updateSettings.execute(
      { allowNegativeStock: false, expectedVersion: 0 },
      kit.context(),
    );
    await stock(kit, [
      { variantId: VARIANT_TEA, quantity: '3', unitCost: '1000', batch: { batchNumber: 'B1' } },
    ]);
    const batchId = [...kit.db.batches.values()][0]?.id ?? '';
    const unbatched = await draft(kit, [{ variantId: VARIANT_TEA, quantity: '1' }]);
    const refused = await kit.module.useCases.dispatchTransfer.execute(
      { transferId: unbatched.id },
      kit.context(),
    );
    expect(!refused.ok && refused.error.code).toBe('INSUFFICIENT_STOCK');
    const batched = await draft(kit, [{ variantId: VARIANT_TEA, quantity: '2', batchId }]);
    expect(
      (
        await kit.module.useCases.dispatchTransfer.execute(
          { transferId: batched.id },
          kit.context(),
        )
      ).ok,
    ).toBe(true);
    await kit.module.useCases.receiveTransfer.execute(
      { transferId: batched.id, receiptId: kit.ids.next() },
      kit.context(),
    );
    const balances = [...kit.db.batchStock.entries()].map(([k, v]) => [
      k.endsWith(LOCATION_WAREHOUSE) ? 'warehouse' : 'main',
      v,
    ]);
    expect(balances).toEqual([
      ['main', 1000n],
      ['warehouse', 2000n],
    ]);
  });
});
