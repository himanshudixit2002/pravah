import {
  CreditNoteIssued,
  GoodsReceived,
  InvoiceIssued,
  InvoiceVoided,
  OrderPlaced,
  OrderStatusChanged,
  PrizeFulfilled,
} from '@pravah/events';
import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  FIXTURE_ORG,
  FIXTURE_OTHER_ORG,
  LOCATION_MAIN,
  LOCATION_WAREHOUSE,
  PRODUCT_TEA,
  VARIANT_PHONE,
  VARIANT_RICE,
  VARIANT_TEA,
} from '../domain/testing/fixtures';
import { createInventoryTestKit, type InventoryTestKit } from '../infrastructure/test-kit';

const at = '2026-04-01T09:00:00.000Z';
const money = (amount: string) => ({ amount, currency: 'INR' });
const qty = (scaled: string) => ({ scaled, unit: 'pcs' });
const CUSTOMER = '66666666-0000-4000-8000-000000000009';

async function stock(
  kit: InventoryTestKit,
  variantId: string,
  quantity: string,
  locationId: string = LOCATION_MAIN,
  extra: Record<string, unknown> = {},
) {
  const result = await kit.module.useCases.receiveStock.execute(
    {
      locationId,
      reference: { type: 'opening', id: kit.ids.next() },
      lines: [{ variantId, quantity, unitCost: { amount: '1000', currency: 'INR' }, ...extra }],
    },
    kit.context(),
  );
  if (!result.ok) throw new Error(result.error.toString());
}

describe('queries', () => {
  it('lists stock with names, search, low-only filter, branch scope and keyset pages', async () => {
    const kit = createInventoryTestKit();
    kit.variants.update(VARIANT_RICE, { reorderLevel: 5000n });
    await stock(kit, VARIANT_TEA, '3');
    await stock(kit, VARIANT_RICE, '2');
    await stock(kit, VARIANT_TEA, '1', LOCATION_WAREHOUSE);
    const all = await kit.module.queries.getStockLevels.execute({ limit: 2 }, kit.context());
    expect(all.ok && all.value.items.map((i) => [i.productName, i.locationId])).toEqual([
      ['Basmati Rice', LOCATION_MAIN],
      ['Masala Chai', LOCATION_MAIN],
    ]);
    const next = await kit.module.queries.getStockLevels.execute(
      { limit: 2, cursor: all.ok ? (all.value.nextCursor ?? '') : '' },
      kit.context(),
    );
    expect(next.ok && next.value.items.map((i) => i.locationId)).toEqual([LOCATION_WAREHOUSE]);
    expect(next.ok && next.value.nextCursor).toBeNull();
    const low = await kit.module.queries.getStockLevels.execute({ lowOnly: true }, kit.context());
    expect(low.ok && low.value.items.map((i) => [i.sku, i.isLow, i.reorderLevel])).toEqual([
      ['RICE-1KG', true, '5'],
    ]);
    const search = await kit.module.queries.getStockLevels.execute(
      { search: 'chai' },
      kit.context(['inventory.view'], [LOCATION_WAREHOUSE]),
    );
    expect(search.ok && search.value.items.map((i) => i.locationId)).toEqual([LOCATION_WAREHOUSE]);
    const outside = await kit.module.queries.getStockLevels.execute(
      { locationId: LOCATION_MAIN },
      kit.context(['inventory.view'], [LOCATION_WAREHOUSE]),
    );
    expect(!outside.ok && outside.error.code).toBe('FORBIDDEN');
    const accountant = await kit.module.queries.getStockLevels.execute(
      {},
      kit.context(['ledger.view']),
    );
    expect(!accountant.ok && accountant.error.code).toBe('FORBIDDEN');
  });

  it('pages the movements ledger newest first behind inventory.full', async () => {
    const kit = createInventoryTestKit();
    await stock(kit, VARIANT_TEA, '3');
    kit.clock.advance(60_000);
    await stock(kit, VARIANT_TEA, '2');
    kit.clock.advance(60_000);
    await stock(kit, VARIANT_RICE, '1');
    const first = await kit.module.queries.getMovements.execute({ limit: 2 }, kit.context());
    expect(first.ok && first.value.items.map((m) => m.quantity)).toEqual(['1', '2']);
    const rest = await kit.module.queries.getMovements.execute(
      { limit: 2, cursor: first.ok ? (first.value.nextCursor ?? '') : '' },
      kit.context(),
    );
    expect(rest.ok && rest.value.items.map((m) => m.quantity)).toEqual(['3']);
    const filtered = await kit.module.queries.getMovements.execute(
      { variantId: VARIANT_RICE, type: 'opening' },
      kit.context(),
    );
    expect(filtered.ok && filtered.value.items).toHaveLength(1);
    kit.entitlements.deny('inventory.full');
    const denied = await kit.module.queries.getMovements.execute({}, kit.context());
    expect(!denied.ok && denied.error.code).toBe('FEATURE_NOT_IN_PLAN');
  });

  it('values stock, lists expiring batches, finds serials and low-stock alerts', async () => {
    const kit = createInventoryTestKit();
    kit.variants.update(VARIANT_TEA, { reorderLevel: 10000n });
    await stock(kit, VARIANT_TEA, '4', LOCATION_MAIN, {
      batch: { batchNumber: 'OLD', expiryDate: '2026-03-30' },
    });
    await stock(kit, VARIANT_TEA, '1', LOCATION_MAIN, {
      batch: { batchNumber: 'SOON', expiryDate: '2026-04-20' },
    });
    await stock(kit, VARIANT_TEA, '1', LOCATION_MAIN, {
      batch: { batchNumber: 'LATER', expiryDate: '2026-09-01' },
    });
    await stock(kit, VARIANT_PHONE, '1', LOCATION_MAIN, { serialNumbers: ['IMEI-77'] });
    const valuation = await kit.module.queries.getValuationReport.execute({}, kit.context());
    expect(valuation.ok && valuation.value).toMatchObject({
      method: 'weighted_average',
      totalValue: { amount: '7000' },
    });
    const expiring = await kit.module.queries.getExpiringBatches.execute({}, kit.context());
    expect(
      expiring.ok && expiring.value.map((b) => [b.batchNumber, b.daysToExpiry, b.isExpired]),
    ).toEqual([
      ['OLD', -2, true],
      ['SOON', 19, false],
    ]);
    const serial = await kit.module.queries.lookupSerial.execute(
      { serial: 'IMEI-77' },
      kit.context(),
    );
    expect(serial.ok && serial.value).toMatchObject({
      productName: 'Phone',
      status: 'in_stock',
      locationId: LOCATION_MAIN,
    });
    const none = await kit.module.queries.lookupSerial.execute({ serial: 'nope' }, kit.context());
    expect(none.ok && none.value).toBeNull();
    const checked = await kit.module.useCases.checkLowStock.execute({}, kit.context());
    expect(checked.ok && checked.value).toEqual({ opened: 1, cleared: 0 });
    const alerts = await kit.module.queries.listLowStock.execute({}, kit.context());
    expect(alerts.ok && alerts.value.map((a) => [a.productName, a.onHand, a.reorderLevel])).toEqual(
      [['Masala Chai', '6', '10']],
    );
    expect((await kit.module.useCases.checkLowStock.runScheduled('job-1', kit.clock)).ok).toBe(
      true,
    );
    expect(kit.bus.ofName('StockLow')).toHaveLength(1);
  });

  it('reads and updates settings with optimistic concurrency and re-expresses FIFO layers', async () => {
    const kit = createInventoryTestKit();
    await stock(kit, VARIANT_TEA, '4');
    const before = await kit.module.queries.getSettings.execute(
      {},
      kit.context(['inventory.view']),
    );
    expect(before.ok && before.value).toEqual({
      valuationMethod: 'weighted_average',
      allowNegativeStock: true,
      expiryAlertDays: 30,
      version: 0,
    });
    const manager = await kit.module.useCases.updateSettings.execute(
      { valuationMethod: 'fifo', expectedVersion: 0 },
      kit.context(['inventory.adjust']),
    );
    expect(!manager.ok && manager.error.code).toBe('FORBIDDEN');
    const saved = await kit.module.useCases.updateSettings.execute(
      { valuationMethod: 'fifo', expectedVersion: 0 },
      kit.context(),
    );
    expect(saved.ok && saved.value.version).toBe(1);
    const position = [...kit.db.positions.values()][0];
    expect(position?.valuation.layers.map((l) => [l.quantityRemaining, l.valueRemaining])).toEqual([
      [4000n, 4000n],
    ]);
    const stale = await kit.module.useCases.updateSettings.execute(
      { allowNegativeStock: false, expectedVersion: 0 },
      kit.context(),
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
  });

  it('tells anyone whether a listed variant is in stock, never how many', async () => {
    const kit = createInventoryTestKit();
    kit.variants.update(VARIANT_RICE, { isPublished: false });
    await stock(kit, VARIANT_TEA, '1');
    const result = await kit.module.queries.getPublicAvailability.execute({
      organizationId: FIXTURE_ORG,
      variantIds: [VARIANT_TEA, VARIANT_RICE, kit.items.service.variantId, VARIANT_PHONE],
    });
    expect(result.ok && result.value).toEqual([
      { variantId: VARIANT_TEA, inStock: true },
      { variantId: kit.items.service.variantId, inStock: true },
      { variantId: VARIANT_PHONE, inStock: false },
    ]);
    const other = await kit.module.queries.getPublicAvailability.execute({
      organizationId: FIXTURE_OTHER_ORG,
      variantIds: [VARIANT_TEA],
    });
    expect(other.ok && other.value).toEqual([]);
  });

  it('sets per-location reorder levels and alerts at once', async () => {
    const kit = createInventoryTestKit();
    await stock(kit, VARIANT_TEA, '3');
    const set = await kit.module.useCases.setReorderLevel.execute(
      { variantId: VARIANT_TEA, locationId: LOCATION_MAIN, reorderLevel: '5' },
      kit.context(),
    );
    expect(set.ok && set.value).toMatchObject({
      reorderLevel: '5',
      reorderLevelOverride: '5',
      isLow: true,
    });
    expect(kit.bus.ofName('StockLow')).toHaveLength(1);
    const cleared = await kit.module.useCases.setReorderLevel.execute(
      { variantId: VARIANT_TEA, locationId: LOCATION_MAIN, reorderLevel: null },
      kit.context(),
    );
    expect(cleared.ok && cleared.value).toMatchObject({ reorderLevel: null, isLow: false });
    expect(kit.db.alerts.every((a) => a.clearedAt !== null)).toBe(true);
  });
});

describe('event handlers', () => {
  const ids = {
    org: FIXTURE_ORG,
    invoice: '44444444-0000-4000-8000-0000000000e1',
    order: '88888888-0000-4000-8000-0000000000e1',
  };

  it('receives goods receipts and ignores the replay purchasing already applied', async () => {
    const kit = createInventoryTestKit();
    kit.subscribe(kit.module.handlers);
    const payload = {
      organizationId: ids.org,
      receiptId: '33333333-0000-4000-8000-0000000000e1',
      purchaseOrderId: null,
      locationId: LOCATION_WAREHOUSE,
      lines: [
        { productId: PRODUCT_TEA, variantId: null, quantity: qty('5000'), unitCost: money('4000') },
        {
          productId: PRODUCT_TEA,
          variantId: VARIANT_TEA,
          quantity: qty('1000'),
          unitCost: money('4000'),
        },
      ],
      receivedAt: at,
    };
    await kit.bus.publish([
      GoodsReceived.create(payload, {
        id: kit.ids.next(),
        occurredAt: kit.clock.now(),
        organizationId: ids.org,
      }),
    ]);
    await kit.bus.publish([
      GoodsReceived.create(payload, {
        id: kit.ids.next(),
        occurredAt: kit.clock.now(),
        organizationId: ids.org,
      }),
    ]);
    expect(kit.bus.reports.every((r) => r.allSucceeded)).toBe(true);
    const level = await kit.deps.stock.findLevel(
      ids.org,
      kit.items.tea.variantId,
      LOCATION_WAREHOUSE,
    );
    expect(level.ok && level.value).toMatchObject({ onHand: 6000n, value: 24000n });
  });

  it('issues invoices, returns voided ones and credit notes with returned lines', async () => {
    const kit = createInventoryTestKit();
    kit.subscribe(kit.module.handlers);
    await stock(kit, VARIANT_TEA, '10');
    const line = {
      lineId: '77777777-0000-4000-8000-0000000000e1',
      productId: PRODUCT_TEA,
      variantId: VARIANT_TEA,
      categoryId: null,
      description: 'Chai',
      hsnSac: null,
      quantity: qty('4000'),
      unitPrice: money('10000'),
      discount: money('0'),
      taxableAmount: money('40000'),
      taxAmount: money('2000'),
      total: money('42000'),
    };
    const invoice = InvoiceIssued.create(
      {
        organizationId: ids.org,
        branchId: null,
        invoiceId: ids.invoice,
        invoiceNumber: 'INV/1',
        customerId: null,
        issuedAt: at,
        dueAt: null,
        placeOfSupplyStateCode: null,
        reverseCharge: false,
        currency: 'INR',
        subtotal: money('40000'),
        discountTotal: money('0'),
        taxTotal: money('2000'),
        roundOff: money('0'),
        grandTotal: money('42000'),
        taxBreakup: [],
        fingerprint: 'f',
        lines: [
          line,
          {
            ...line,
            lineId: '77777777-0000-4000-8000-0000000000e2',
            productId: null,
            variantId: null,
          },
        ],
      },
      { id: kit.ids.next(), occurredAt: kit.clock.now(), organizationId: ids.org },
    );
    await kit.bus.publish([invoice]);
    await kit.bus.publish([{ ...invoice, id: kit.ids.next() }]);
    expect(kit.bus.ofName('InventoryIssued')).toHaveLength(1);
    const creditNote = '45454545-0000-4000-8000-0000000000e1';
    kit.creditNotes.register(ids.org, creditNote, [
      { variantId: kit.items.tea.variantId, productId: null, quantity: 1000n },
    ]);
    await kit.bus.publish([
      CreditNoteIssued.create(
        {
          organizationId: ids.org,
          creditNoteId: creditNote,
          creditNoteNumber: 'CN/1',
          invoiceId: ids.invoice,
          customerId: null,
          reason: 'damaged',
          subtotal: money('10000'),
          taxTotal: money('500'),
          total: money('10500'),
          taxBreakup: [],
          issuedAt: at,
        },
        { id: kit.ids.next(), occurredAt: kit.clock.now(), organizationId: ids.org },
      ),
      CreditNoteIssued.create(
        {
          organizationId: ids.org,
          creditNoteId: '45454545-0000-4000-8000-0000000000e2',
          creditNoteNumber: 'CN/2',
          invoiceId: ids.invoice,
          customerId: null,
          reason: 'price',
          subtotal: money('100'),
          taxTotal: money('0'),
          total: money('100'),
          taxBreakup: [],
          issuedAt: at,
        },
        { id: kit.ids.next(), occurredAt: kit.clock.now(), organizationId: ids.org },
      ),
      InvoiceVoided.create(
        {
          organizationId: ids.org,
          invoiceId: ids.invoice,
          customerId: null,
          reason: 'mistake',
          voidedAt: at,
          grandTotal: money('42000'),
        },
        { id: kit.ids.next(), occurredAt: kit.clock.now(), organizationId: ids.org },
      ),
    ]);
    expect(kit.bus.reports.every((r) => r.allSucceeded)).toBe(true);
    expect(
      kit.bus
        .ofName('InventoryReturned')
        .map((e) => [e.payload.sourceType, e.payload.lines[0]?.quantity.scaled]),
    ).toEqual([
      ['credit_note', '1000'],
      ['invoice_void', '3000'],
    ]);
    const level = await kit.deps.stock.findLevel(ids.org, kit.items.tea.variantId, LOCATION_MAIN);
    expect(level.ok && level.value?.onHand).toBe(10000n);
  });

  it('follows an order from placed to confirmed to delivered, and releases on cancel', async () => {
    const kit = createInventoryTestKit();
    kit.subscribe(kit.module.handlers);
    await stock(kit, VARIANT_TEA, '5');
    const meta = () => ({
      id: kit.ids.next(),
      occurredAt: kit.clock.now(),
      organizationId: ids.org,
    });
    const status = (
      orderId: string,
      toStatus: 'confirmed' | 'delivered' | 'cancelled' | 'packed',
      invoiceId: string | null = null,
    ) =>
      OrderStatusChanged.create(
        {
          organizationId: ids.org,
          orderId,
          customerId: CUSTOMER,
          fromStatus: null,
          toStatus,
          at,
          note: null,
          trackingNumber: null,
          trackingUrl: null,
          invoiceId,
        },
        meta(),
      );
    const placed = (orderId: string) =>
      OrderPlaced.create(
        {
          organizationId: ids.org,
          orderId,
          orderNumber: 'ORD/1',
          customerId: CUSTOMER,
          branchId: LOCATION_MAIN,
          fulfilmentMethod: 'pickup',
          paymentMode: 'pay_at_store',
          total: money('20000'),
          lines: [
            {
              productId: PRODUCT_TEA,
              variantId: null,
              quantity: qty('2000'),
              unitPrice: money('10000'),
            },
          ],
          placedAt: at,
        },
        meta(),
      );
    await kit.bus.publish([
      placed(ids.order),
      status(ids.order, 'confirmed'),
      status(ids.order, 'packed'),
    ]);
    let level = await kit.deps.stock.findLevel(ids.org, kit.items.tea.variantId, LOCATION_MAIN);
    expect(level.ok && level.value?.reserved).toBe(2000n);
    await kit.bus.publish([status(ids.order, 'delivered')]);
    level = await kit.deps.stock.findLevel(ids.org, kit.items.tea.variantId, LOCATION_MAIN);
    expect(level.ok && level.value).toMatchObject({ reserved: 0n, onHand: 3000n });
    expect(kit.bus.ofName('InventoryIssued').at(-1)?.payload.sourceType).toBe('order');
    const second = '88888888-0000-4000-8000-0000000000e2';
    await kit.bus.publish([
      placed(second),
      status(second, 'confirmed'),
      status(second, 'cancelled'),
    ]);
    const third = '88888888-0000-4000-8000-0000000000e3';
    await kit.bus.publish([
      placed(third),
      status(third, 'confirmed'),
      status(third, 'delivered', ids.invoice),
    ]);
    level = await kit.deps.stock.findLevel(ids.org, kit.items.tea.variantId, LOCATION_MAIN);
    expect(level.ok && level.value).toMatchObject({ reserved: 0n, onHand: 3000n });
    expect(kit.bus.reports.every((r) => r.allSucceeded)).toBe(true);
  });

  it('issues prizes handed over from stock, one per winner', async () => {
    const kit = createInventoryTestKit();
    kit.subscribe(kit.module.handlers);
    await stock(kit, VARIANT_TEA, '2');
    const prize = (costSource: 'inventory' | 'cash', productId: string | null) =>
      PrizeFulfilled.create(
        {
          organizationId: ids.org,
          winnerId: '99999999-0000-4000-8000-0000000000e1',
          customerId: CUSTOMER,
          prizeId: '99999999-0000-4000-8000-0000000000f1',
          value: money('5000'),
          costSource,
          productId,
          fulfilledAt: at,
        },
        { id: kit.ids.next(), occurredAt: kit.clock.now(), organizationId: ids.org },
      );
    await kit.bus.publish([
      prize('inventory', PRODUCT_TEA),
      prize('inventory', PRODUCT_TEA),
      prize('cash', PRODUCT_TEA),
      prize('inventory', null),
    ]);
    expect(kit.bus.ofName('InventoryIssued').map((e) => e.payload.sourceType)).toEqual(['prize']);
    const level = await kit.deps.stock.findLevel(ids.org, kit.items.tea.variantId, LOCATION_MAIN);
    expect(level.ok && level.value?.onHand).toBe(1000n);
    expect(asId<'BranchId'>(LOCATION_MAIN)).toBe(LOCATION_MAIN);
  });
});
