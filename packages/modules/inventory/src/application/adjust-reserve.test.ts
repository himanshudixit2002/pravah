import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  FIXTURE_ORG,
  LOCATION_MAIN,
  LOCATION_WAREHOUSE,
  VARIANT_PHONE,
  VARIANT_RICE,
  VARIANT_SERVICE,
  VARIANT_TEA,
} from '../domain/testing/fixtures';
import { createInventoryTestKit, type InventoryTestKit } from '../infrastructure/test-kit';

const ORDER = '88888888-0000-4000-8000-000000000001';

async function stock(
  kit: InventoryTestKit,
  variantId: string,
  quantity: string,
  locationId: string = LOCATION_MAIN,
  unitCost = '1000',
) {
  const result = await kit.module.useCases.receiveStock.execute(
    {
      locationId,
      reference: { type: 'opening', id: kit.ids.next() },
      lines: [{ variantId, quantity, unitCost: { amount: unitCost, currency: 'INR' } }],
    },
    kit.context(),
  );
  if (!result.ok) throw new Error(result.error.toString());
}

const onHand = async (
  kit: InventoryTestKit,
  variantId: string = VARIANT_TEA,
  locationId: string = LOCATION_MAIN,
) => {
  const level = await kit.deps.stock.findLevel(
    FIXTURE_ORG,
    asId<'VariantId'>(variantId),
    asId<'BranchId'>(locationId),
  );
  return level.ok ? level.value : null;
};

describe('AdjustStock', () => {
  it('applies signed deltas and stock-take counts with a reason and publishes StockAdjusted', async () => {
    const kit = createInventoryTestKit();
    await stock(kit, VARIANT_TEA, '10');
    const result = await kit.module.useCases.adjustStock.execute(
      {
        locationId: LOCATION_MAIN,
        reason: 'Monthly count',
        lines: [
          { variantId: VARIANT_TEA, counted: '7' },
          { variantId: VARIANT_RICE, delta: '2.5', unitCost: { amount: '8000', currency: 'INR' } },
        ],
      },
      kit.context(['inventory.adjust']),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.movements.map((m) => [m.type, m.quantity, m.totalCost.amount])).toEqual([
      ['adjustment', '-3', '3000'],
      ['adjustment', '2.5', '20000'],
    ]);
    expect((await onHand(kit))?.onHand).toBe(7000n);
    const events = kit.bus.ofName('StockAdjusted');
    expect(events.map((e) => [e.payload.delta.scaled, e.payload.reason])).toEqual([
      ['-3000', 'Monthly count'],
      ['2500', 'Monthly count'],
    ]);
  });

  it('refuses missing reasons, untracked items, positive damage and duplicate lines', async () => {
    const kit = createInventoryTestKit();
    const ctx = kit.context();
    const noReason = await kit.module.useCases.adjustStock.execute(
      { locationId: LOCATION_MAIN, reason: '   ', lines: [{ variantId: VARIANT_TEA, delta: '1' }] },
      ctx,
    );
    expect(!noReason.ok && noReason.error.code).toBe('VALIDATION_FAILED');
    const service = await kit.module.useCases.adjustStock.execute(
      {
        locationId: LOCATION_MAIN,
        reason: 'x',
        lines: [{ variantId: VARIANT_SERVICE, delta: '1' }],
      },
      ctx,
    );
    expect(!service.ok && service.error.code).toBe('INVENTORY_NOT_TRACKED');
    const damage = await kit.module.useCases.adjustStock.execute(
      {
        locationId: LOCATION_MAIN,
        reason: 'x',
        lines: [{ variantId: VARIANT_TEA, kind: 'damage', delta: '1' }],
      },
      ctx,
    );
    expect(!damage.ok && damage.error.code).toBe('VALIDATION_FAILED');
    const twice = await kit.module.useCases.adjustStock.execute(
      {
        locationId: LOCATION_MAIN,
        reason: 'x',
        lines: [
          { variantId: VARIANT_TEA, delta: '1' },
          { variantId: VARIANT_TEA, delta: '2' },
        ],
      },
      ctx,
    );
    expect(!twice.ok && twice.error.code).toBe('VALIDATION_FAILED');
    const cashier = await kit.module.useCases.adjustStock.execute(
      { locationId: LOCATION_MAIN, reason: 'x', lines: [{ variantId: VARIANT_TEA, delta: '1' }] },
      kit.context(['inventory.view', 'pos.use']),
    );
    expect(!cashier.ok && cashier.error.code).toBe('FORBIDDEN');
    expect(kit.db.movements).toHaveLength(0);
  });

  it('writes off damaged stock under the negative-stock policy and replays an idempotency key', async () => {
    const kit = createInventoryTestKit();
    await kit.module.useCases.updateSettings.execute(
      { allowNegativeStock: false, expectedVersion: 0 },
      kit.context(),
    );
    await stock(kit, VARIANT_TEA, '2');
    const input = {
      locationId: LOCATION_MAIN,
      reason: 'Rain damage',
      idempotencyKey: 'adjust-0001',
      lines: [{ variantId: VARIANT_TEA, kind: 'damage' as const, delta: '-2' }],
    };
    const first = await kit.module.useCases.adjustStock.execute(input, kit.context());
    expect(first.ok && first.value.movements[0]?.type).toBe('damage');
    const again = await kit.module.useCases.adjustStock.execute(input, kit.context());
    expect(again.ok && again.value).toMatchObject({
      replayed: true,
      adjustmentId: first.ok ? first.value.adjustmentId : '',
    });
    expect(kit.bus.ofName('StockAdjusted')).toHaveLength(1);
    const beyond = await kit.module.useCases.adjustStock.execute(
      {
        locationId: LOCATION_MAIN,
        reason: 'Lost',
        lines: [{ variantId: VARIANT_TEA, delta: '-1' }],
      },
      kit.context(),
    );
    expect(!beyond.ok && beyond.error.code).toBe('INSUFFICIENT_STOCK');
  });

  it('adds found stock at the current average and registers new serials', async () => {
    const kit = createInventoryTestKit();
    await stock(kit, VARIANT_TEA, '4', LOCATION_MAIN, '2500');
    const found = await kit.module.useCases.adjustStock.execute(
      {
        locationId: LOCATION_MAIN,
        reason: 'Found in store room',
        lines: [
          { variantId: VARIANT_TEA, delta: '2' },
          { variantId: VARIANT_PHONE, delta: '1', serialNumbers: ['IMEI-9'] },
        ],
      },
      kit.context(),
    );
    expect(found.ok && found.value.movements.map((m) => m.unitCost.amount)).toEqual([
      '2500',
      '800000',
    ]);
    expect([...kit.db.serials.values()].map((s) => s.serial)).toEqual(['IMEI-9']);
  });
});

describe('Reservations', () => {
  const reference = { type: 'order' as const, id: ORDER };

  it('holds stock against available quantity and releases it', async () => {
    const kit = createInventoryTestKit();
    await kit.module.useCases.updateSettings.execute(
      { allowNegativeStock: false, expectedVersion: 0 },
      kit.context(),
    );
    await stock(kit, VARIANT_TEA, '5');
    const held = await kit.module.useCases.reserveStock.execute(
      { locationId: LOCATION_MAIN, reference, lines: [{ variantId: VARIANT_TEA, quantity: '4' }] },
      kit.context(['order.manage']),
    );
    expect(held.ok && held.value.lines.map((l) => [l.status, l.quantity])).toEqual([
      ['active', '4'],
    ]);
    expect(await onHand(kit)).toMatchObject({ reserved: 4000n, available: 1000n });
    const again = await kit.module.useCases.reserveStock.execute(
      { locationId: LOCATION_MAIN, reference, lines: [{ variantId: VARIANT_TEA, quantity: '4' }] },
      kit.context(),
    );
    expect(again.ok && again.value.replayed).toBe(true);
    const other = await kit.module.useCases.reserveStock.execute(
      {
        locationId: LOCATION_MAIN,
        reference: { type: 'order', id: kit.ids.next() },
        lines: [{ variantId: VARIANT_TEA, quantity: '2' }],
      },
      kit.context(),
    );
    expect(!other.ok && other.error.code).toBe('INSUFFICIENT_STOCK');
    const sale = await kit.module.useCases.issueStock.execute(
      {
        locationId: LOCATION_MAIN,
        reference: { type: 'invoice', id: kit.ids.next() },
        lines: [{ variantId: VARIANT_TEA, quantity: '2' }],
      },
      kit.context(),
    );
    expect(!sale.ok && sale.error.code).toBe('INSUFFICIENT_STOCK');
    const released = await kit.module.useCases.releaseReservation.execute(
      { reference },
      kit.context(),
    );
    expect(released.ok && released.value.lines[0]?.status).toBe('released');
    expect((await onHand(kit))?.reserved).toBe(0n);
    const twice = await kit.module.useCases.releaseReservation.execute(
      { reference },
      kit.context(),
    );
    expect(twice.ok && twice.value.replayed).toBe(true);
    const viewer = await kit.module.useCases.releaseReservation.execute(
      { reference },
      kit.context(['inventory.view']),
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
  });

  it('stages lines, activates them on confirmation and ships them with the order issue', async () => {
    const kit = createInventoryTestKit();
    await stock(kit, VARIANT_TEA, '5', LOCATION_WAREHOUSE);
    const staged = await kit.deps.stock.stageReservation(
      {
        organizationId: FIXTURE_ORG,
        locationId: LOCATION_WAREHOUSE,
        reference,
        lines: [
          { variantId: kit.items.tea.variantId, productId: null, quantity: 2000n },
          { variantId: kit.items.service.variantId, productId: null, quantity: 1000n },
        ],
      },
      { actorId: null, correlationId: 'c', causationId: null, now: kit.clock.now() },
    );
    expect(staged.ok && staged.value.lines.map((l) => l.status)).toEqual(['pending']);
    expect((await onHand(kit, VARIANT_TEA, LOCATION_WAREHOUSE))?.reserved).toBe(0n);
    const confirmed = await kit.module.useCases.reserveStock.execute({ reference }, kit.context());
    expect(confirmed.ok && confirmed.value.lines[0]?.status).toBe('active');
    expect((await onHand(kit, VARIANT_TEA, LOCATION_WAREHOUSE))?.reserved).toBe(2000n);
    const shipped = await kit.deps.stock.issue(
      {
        organizationId: FIXTURE_ORG,
        locationId: null,
        reference,
        lines: null,
        allowNegative: null,
      },
      { actorId: null, correlationId: 'c', causationId: null, now: kit.clock.now() },
    );
    expect(shipped.ok && shipped.value).toMatchObject({
      locationId: LOCATION_WAREHOUSE,
      totalCost: 2000n,
    });
    expect(await onHand(kit, VARIANT_TEA, LOCATION_WAREHOUSE)).toMatchObject({
      reserved: 0n,
      onHand: 3000n,
    });
    expect(kit.db.reservations.map((r) => r.status)).toEqual(['consumed']);
    const invoiceOnly = await kit.deps.stock.issue(
      {
        organizationId: FIXTURE_ORG,
        locationId: null,
        reference: { type: 'invoice', id: ORDER },
        lines: null,
        allowNegative: null,
      },
      { actorId: null, correlationId: 'c', causationId: null, now: kit.clock.now() },
    );
    expect(!invoiceOnly.ok && invoiceOnly.error.code).toBe('INVENTORY_REFERENCE_INVALID');
  });
});
