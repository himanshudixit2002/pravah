import { createClient } from '@supabase/supabase-js';
import { asId, Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { createSupabaseInventory, createSupabaseInventoryDeps } from '../factories';
import { FakeEntitlementService } from '../test-kit';
import {
  FIXTURE_ORG,
  LOCATION_MAIN,
  LOCATION_WAREHOUSE,
  PRODUCT_TEA,
  VARIANT_TEA,
} from '../../domain/testing/fixtures';
import { asClientLike, mapSupabaseError } from './client';
import { FakeInventoryClient } from './fake-client';
import { outboxAppendedBySql } from './publisher';
import { SupabaseBatchRepository } from './batch-repository';
import { SupabaseMovementRepository } from './movement-repository';
import { SupabaseSerialRepository } from './serial-repository';
import { SupabaseSettingsRepository } from './settings-repository';
import { SupabaseStockRepository } from './stock-repository';
import { SupabaseTransferRepository } from './transfer-repository';

const meta = {
  actorId: null,
  correlationId: 'corr-1',
  causationId: null,
  now: new Date('2026-04-01T09:00:00Z'),
};
const MOVEMENT = 'ffffffff-0000-4000-8000-000000000001';
const REF = '44444444-0000-4000-8000-000000000001';
const at = '2026-04-01T09:00:00.123456Z';

const allocation = {
  batchId: null,
  quantityScaled: '2000',
  totalCostMinor: '12000',
  movementId: MOVEMENT,
};
const alert = {
  id: 'abababab-0000-4000-8000-000000000001',
  organizationId: FIXTURE_ORG,
  variantId: VARIANT_TEA,
  productId: PRODUCT_TEA,
  locationId: LOCATION_MAIN,
  unit: 'pcs',
  onHandScaled: '1000',
  reorderLevelScaled: '5000',
  alertedAt: at,
  clearedAt: null,
};
const movement = {
  id: MOVEMENT,
  organizationId: FIXTURE_ORG,
  locationId: LOCATION_MAIN,
  variantId: VARIANT_TEA,
  productId: PRODUCT_TEA,
  type: 'adjustment',
  quantityScaled: '-2000',
  unit: 'pcs',
  unitCostMinor: '6000',
  totalCostMinor: '12000',
  currency: 'INR',
  reason: 'count',
  referenceType: 'adjustment',
  referenceId: REF,
  relatedType: null,
  relatedId: null,
  batchId: null,
  serialNumbers: [],
  occurredAt: at,
  createdBy: null,
};
const level = {
  organizationId: FIXTURE_ORG,
  variantId: VARIANT_TEA,
  productId: PRODUCT_TEA,
  locationId: LOCATION_MAIN,
  productName: 'Masala Chai',
  variantName: null,
  sku: 'CHAI',
  barcode: null,
  unit: 'pcs',
  currency: 'INR',
  onHandScaled: '3000',
  reservedScaled: '1000',
  availableScaled: '2000',
  incomingScaled: '0',
  valueMinor: '18000',
  averageCostMinor: '6000',
  reorderLevelScaled: '5000',
  reorderLevelOverrideScaled: null,
  isLow: true,
  updatedAt: at,
};
const transfer = {
  id: '66666666-0000-4000-8000-000000000001',
  organizationId: FIXTURE_ORG,
  number: 'TRF/2026-27/0001',
  fromLocationId: LOCATION_MAIN,
  toLocationId: LOCATION_WAREHOUSE,
  status: 'dispatched',
  notes: null,
  currency: 'INR',
  dispatchedAt: at,
  dispatchedBy: null,
  receivedAt: null,
  cancelledAt: null,
  cancelReason: null,
  version: 2,
  createdAt: at,
  updatedAt: at,
  createdBy: null,
  lines: [
    {
      id: '77777777-0000-4000-8000-000000000001',
      lineNo: 1,
      variantId: VARIANT_TEA,
      productId: PRODUCT_TEA,
      unit: 'pcs',
      quantityScaled: '3000',
      receivedScaled: '1000',
      batchId: null,
      serialNumbers: [],
      receivedSerials: [],
      unitCostMinor: '6000',
      valueMinor: '18000',
      valueReceivedMinor: '6000',
    },
  ],
};

describe('real supabase-js client', () => {
  it('exposes the query chain and rpc the adapters rely on (no network until awaited)', () => {
    const real = createClient('http://127.0.0.1:54321', 'anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const like = asClientLike(real);
    const chain = like
      .from('batches')
      .select('*')
      .eq('organization_id', FIXTURE_ORG)
      .order('batch_number');
    expect(typeof chain.then).toBe('function');
    expect(typeof chain.maybeSingle).toBe('function');
    expect(typeof like.rpc('inventory_issue', {}).then).toBe('function');
    const deps = createSupabaseInventoryDeps({
      client: real,
      entitlements: new FakeEntitlementService(),
    });
    expect(deps.stock).toBeInstanceOf(SupabaseStockRepository);
    expect(deps.publisher).toBe(outboxAppendedBySql);
    expect(
      createSupabaseInventory({ client: real, entitlements: new FakeEntitlementService() }).module
        .handlers,
    ).toHaveLength(7);
  });
});

describe('SupabaseStockRepository', () => {
  it('issues through inventory_issue with string quantities and maps the result', async () => {
    const client = new FakeInventoryClient().respondTo('inventory_issue', {
      organizationId: FIXTURE_ORG,
      referenceType: 'invoice',
      referenceId: REF,
      locationId: LOCATION_MAIN,
      replayed: false,
      currency: 'INR',
      totalCostMinor: '12000',
      lines: [
        {
          variantId: VARIANT_TEA,
          productId: PRODUCT_TEA,
          unit: 'pcs',
          quantityScaled: '2000',
          tracked: true,
          unitCostMinor: '6000',
          totalCostMinor: '12000',
          allocations: [allocation],
        },
      ],
      alerts: [alert],
    });
    const repo = new SupabaseStockRepository(client);
    const result = await repo.issue(
      {
        organizationId: FIXTURE_ORG,
        locationId: LOCATION_MAIN,
        reference: { type: 'invoice', id: REF },
        lines: [
          {
            variantId: VARIANT_TEA,
            productId: null,
            quantity: 2000n,
            batchId: null,
            serialNumbers: [],
          },
        ],
        allowNegative: false,
      },
      meta,
    );
    expect(client.lastCall()).toEqual({
      fn: 'inventory_issue',
      args: {
        p_org: FIXTURE_ORG,
        p_location: LOCATION_MAIN,
        p_reference_type: 'invoice',
        p_reference_id: REF,
        p_lines: [{ variantId: VARIANT_TEA, quantityScaled: '2000' }],
        p_allow_negative: false,
        p_correlation_id: 'corr-1',
      },
    });
    expect(result.ok && result.value).toMatchObject({ totalCost: 12000n, replayed: false });
    expect(result.ok && result.value.lines[0]?.allocations[0]).toMatchObject({
      quantity: 2000n,
      totalCost: 12000n,
    });
    expect(result.ok && result.value.alerts[0]).toMatchObject({
      onHandAtAlert: 1000n,
      reorderLevelAtAlert: 5000n,
    });
  });

  it('sends receipt costs with their currency and batch details', async () => {
    const client = new FakeInventoryClient().respondTo('inventory_receive', {
      organizationId: FIXTURE_ORG,
      referenceType: 'goods_receipt',
      referenceId: REF,
      locationId: LOCATION_MAIN,
      replayed: true,
      currency: 'INR',
      totalCostMinor: '6000',
      lines: [
        {
          variantId: VARIANT_TEA,
          productId: PRODUCT_TEA,
          unit: 'pcs',
          quantityScaled: '1000',
          tracked: true,
          unitCostMinor: '6000',
          totalCostMinor: '6000',
          batchId: null,
          movementId: MOVEMENT,
        },
      ],
    });
    const result = await new SupabaseStockRepository(client).receive(
      {
        organizationId: FIXTURE_ORG,
        locationId: null,
        reference: { type: 'goods_receipt', id: REF },
        lines: [
          {
            variantId: null,
            productId: PRODUCT_TEA,
            quantity: 1000n,
            unitCost: Money.of(6000, 'INR'),
            batchId: null,
            batch: { batchNumber: 'L1', expiryDate: '2026-06-30', manufacturedDate: null },
            serialNumbers: ['S1'],
          },
        ],
        receivedAt: new Date('2026-04-01T00:00:00Z'),
      },
      meta,
    );
    expect(client.lastCall()?.args).toMatchObject({
      p_location: null,
      p_lines: [
        {
          productId: PRODUCT_TEA,
          quantityScaled: '1000',
          unitCostMinor: '6000',
          currency: 'INR',
          batch: { batchNumber: 'L1', expiryDate: '2026-06-30', manufacturedDate: null },
          serialNumbers: ['S1'],
        },
      ],
      p_received_at: '2026-04-01T00:00:00.000Z',
    });
    expect(result.ok && result.value).toMatchObject({ replayed: true, totalCost: 6000n });
  });

  it('adjusts, reserves, stages, releases and returns through their functions', async () => {
    const reservation = {
      organizationId: FIXTURE_ORG,
      referenceType: 'order',
      referenceId: REF,
      replayed: false,
      lines: [
        {
          variantId: VARIANT_TEA,
          productId: PRODUCT_TEA,
          locationId: LOCATION_MAIN,
          unit: 'pcs',
          quantityScaled: '1000',
          status: 'active',
        },
      ],
    };
    const client = new FakeInventoryClient()
      .respondTo('inventory_adjust', {
        organizationId: FIXTURE_ORG,
        adjustmentId: REF,
        locationId: LOCATION_MAIN,
        replayed: false,
        reason: 'count',
        movements: [movement],
        alerts: [],
      })
      .respondTo('inventory_reserve', reservation)
      .respondTo('inventory_stage_reservation', {
        ...reservation,
        lines: [{ ...reservation.lines[0], status: 'pending' }],
      })
      .respondTo('inventory_release', { ...reservation, replayed: true })
      .respondTo('inventory_return', {
        organizationId: FIXTURE_ORG,
        referenceType: 'invoice_void',
        referenceId: REF,
        originalType: 'invoice',
        originalId: REF,
        replayed: false,
        currency: 'INR',
        totalCostMinor: '12000',
        lines: [
          {
            variantId: VARIANT_TEA,
            productId: PRODUCT_TEA,
            unit: 'pcs',
            locationId: LOCATION_MAIN,
            quantityScaled: '2000',
            unitCostMinor: '6000',
            totalCostMinor: '12000',
            allocations: [allocation],
          },
        ],
      });
    const repo = new SupabaseStockRepository(client);
    const adjusted = await repo.adjust(
      {
        organizationId: FIXTURE_ORG,
        locationId: LOCATION_MAIN,
        reason: 'count',
        idempotencyKey: 'key-1',
        lines: [
          {
            variantId: VARIANT_TEA,
            productId: null,
            kind: 'adjustment',
            delta: null,
            counted: 1000n,
            unitCost: null,
            batchId: null,
            batch: null,
            serialNumbers: [],
          },
        ],
      },
      meta,
    );
    expect(client.lastCall()?.args).toMatchObject({
      p_lines: [{ variantId: VARIANT_TEA, kind: 'adjustment', countedScaled: '1000' }],
      p_idempotency_key: 'key-1',
    });
    expect(adjusted.ok && adjusted.value.movements[0]).toMatchObject({
      quantity: -2000n,
      reference: { type: 'adjustment', id: REF },
    });
    const reserved = await repo.reserve(
      {
        organizationId: FIXTURE_ORG,
        locationId: null,
        reference: { type: 'order', id: REF },
        lines: null,
        allowNegative: null,
      },
      meta,
    );
    expect(client.lastCall()?.args).toMatchObject({ p_lines: null });
    expect(reserved.ok && reserved.value.lines[0]).toMatchObject({
      status: 'active',
      quantity: 1000n,
    });
    const staged = await repo.stageReservation(
      {
        organizationId: FIXTURE_ORG,
        locationId: null,
        reference: { type: 'order', id: REF },
        lines: [{ variantId: null, productId: PRODUCT_TEA, quantity: 1000n }],
      },
      meta,
    );
    expect(staged.ok && staged.value.lines[0]?.status).toBe('pending');
    expect(
      (
        await repo.release(
          { organizationId: FIXTURE_ORG, reference: { type: 'order', id: REF } },
          meta,
        )
      ).ok,
    ).toBe(true);
    const returned = await repo.returnStock(
      {
        organizationId: FIXTURE_ORG,
        locationId: null,
        reference: { type: 'invoice_void', id: REF },
        original: { type: 'invoice', id: REF },
        lines: null,
      },
      meta,
    );
    expect(returned.ok && returned.value).toMatchObject({
      totalCost: 12000n,
      original: { type: 'invoice' },
    });
  });

  it('reads levels, valuation, low stock and availability, and pages with server cursors', async () => {
    const client = new FakeInventoryClient()
      .respondTo('inventory_list_stock', {
        items: [level],
        nextCursor: {
          name: 'masala chai',
          variantName: '',
          variantId: VARIANT_TEA,
          locationId: LOCATION_MAIN,
        },
      })
      .respondTo('inventory_valuation', {
        organizationId: FIXTURE_ORG,
        method: 'fifo',
        currency: 'INR',
        locationId: null,
        rows: [
          {
            variantId: VARIANT_TEA,
            productId: PRODUCT_TEA,
            locationId: LOCATION_MAIN,
            productName: 'Masala Chai',
            variantName: null,
            sku: 'CHAI',
            unit: 'pcs',
            onHandScaled: '3000',
            valueMinor: '18000',
            averageCostMinor: '6000',
          },
        ],
        totalValueMinor: '18000',
      })
      .respondTo('inventory_list_low_stock', [
        {
          ...alert,
          productName: 'Masala Chai',
          variantName: null,
          sku: 'CHAI',
          currentOnHandScaled: '1000',
          currentReorderLevelScaled: '5000',
        },
      ])
      .respondTo('inventory_public_availability', [{ variantId: VARIANT_TEA, inStock: true }])
      .respondTo('inventory_set_reorder_level', { level, alerts: [] })
      .respondTo('inventory_check_low_stock', { opened: [alert], cleared: 2 });
    const repo = new SupabaseStockRepository(client);
    const page = await repo.listLevels({
      organizationId: FIXTURE_ORG,
      locationId: null,
      search: 'chai',
      lowOnly: false,
      variantIds: null,
      branchIds: null,
      page: { limit: 1 },
    });
    expect(page.ok && page.value.items[0]).toMatchObject({
      onHand: 3000n,
      available: 2000n,
      isLow: true,
    });
    const cursor = page.ok ? page.value.nextCursor : null;
    expect(cursor).not.toBeNull();
    await repo.listLevels({
      organizationId: FIXTURE_ORG,
      locationId: null,
      search: null,
      lowOnly: true,
      variantIds: null,
      branchIds: null,
      page: { limit: 1, cursor: cursor ?? '' },
    });
    expect(client.lastCall()?.args).toMatchObject({
      p_cursor: { variantId: VARIANT_TEA },
      p_low_only: true,
    });
    expect((await repo.findLevel(FIXTURE_ORG, VARIANT_TEA, LOCATION_MAIN)).ok).toBe(true);
    const valuation = await repo.valuation(FIXTURE_ORG, null, null);
    expect(valuation.ok && valuation.value).toMatchObject({ method: 'fifo', totalValue: 18000n });
    const low = await repo.listLowStock(FIXTURE_ORG, null, null);
    expect(low.ok && low.value[0]).toMatchObject({ onHand: 1000n, reorderLevel: 5000n });
    const available = await repo.publicAvailability(FIXTURE_ORG, [VARIANT_TEA]);
    expect(available.ok && available.value).toEqual([{ variantId: VARIANT_TEA, inStock: true }]);
    const reorder = await repo.setReorderLevel(
      {
        organizationId: FIXTURE_ORG,
        variantId: VARIANT_TEA,
        locationId: LOCATION_MAIN,
        reorderLevel: 5000n,
      },
      meta,
    );
    expect(client.lastCall()?.args).toMatchObject({ p_reorder_level_scaled: '5000' });
    expect(reorder.ok && reorder.value.level.reorderLevel).toBe(5000n);
    const job = await repo.checkLowStock(null, meta);
    expect(job.ok && job.value.cleared).toBe(2);
  });

  it('maps raised codes to domain errors and rejects malformed results', async () => {
    const client = new FakeInventoryClient().respondTo('inventory_issue', null, {
      message: 'INSUFFICIENT_STOCK: 0 available',
      code: 'P0001',
    });
    const failed = await new SupabaseStockRepository(client).issue(
      {
        organizationId: FIXTURE_ORG,
        locationId: null,
        reference: { type: 'invoice', id: REF },
        lines: null,
        allowNegative: null,
      },
      meta,
    );
    expect(!failed.ok && failed.error.code).toBe('INSUFFICIENT_STOCK');
    const broken = new FakeInventoryClient().respondTo('inventory_valuation', { nope: true });
    const shape = await new SupabaseStockRepository(broken).valuation(FIXTURE_ORG, null, null);
    expect(!shape.ok && shape.error.code).toBe('ROW_SHAPE_INVALID');
    expect(
      mapSupabaseError({ message: 'FORBIDDEN: inventory.adjust required', code: '42501' }).code,
    ).toBe('FORBIDDEN');
    expect(mapSupabaseError({ message: 'duplicate', code: '23505' }).code).toBe('CONFLICT');
    expect(mapSupabaseError({ message: 'denied', code: '42501' }).code).toBe('FORBIDDEN');
    expect(mapSupabaseError({ message: 'no jwt', code: '28000' }).code).toBe('UNAUTHENTICATED');
    expect(mapSupabaseError({ message: 'bad', code: '23514' }).code).toBe('VALIDATION_FAILED');
    expect(mapSupabaseError({ message: 'boom' }).code).toBe('UNEXPECTED');
  });
});

describe('other Supabase repositories', () => {
  it('pages movements with filters', async () => {
    const client = new FakeInventoryClient().respondTo('inventory_list_movements', {
      items: [movement],
      nextCursor: null,
    });
    const page = await new SupabaseMovementRepository(client).list({
      organizationId: FIXTURE_ORG,
      locationId: LOCATION_MAIN,
      variantId: VARIANT_TEA,
      type: 'adjustment',
      reference: { type: 'adjustment', id: REF },
      batchId: null,
      from: new Date('2026-01-01T00:00:00Z'),
      to: null,
      branchIds: null,
      page: { limit: 10 },
    });
    expect(client.lastCall()?.args).toMatchObject({
      p_filters: {
        locationId: LOCATION_MAIN,
        variantId: VARIANT_TEA,
        type: 'adjustment',
        referenceType: 'adjustment',
        referenceId: REF,
        from: '2026-01-01T00:00:00.000Z',
      },
      p_cursor: null,
    });
    expect(page.ok && page.value.items[0]?.totalCost).toBe(12000n);
  });

  it('creates, loads, lists, dispatches, receives and cancels transfers', async () => {
    const outcome = { transfer, replayed: false, alerts: [] };
    const client = new FakeInventoryClient()
      .respondTo('inventory_transfer_create', {
        ...outcome,
        transfer: { ...transfer, status: 'draft', dispatchedAt: null, version: 1 },
      })
      .respondTo('inventory_get_transfer', transfer)
      .respondTo('inventory_list_transfers', {
        items: [transfer],
        nextCursor: { createdAt: at, id: transfer.id },
      })
      .respondTo('inventory_transfer_dispatch', outcome)
      .respondTo('inventory_transfer_receive', { ...outcome, replayed: true })
      .respondTo('inventory_transfer_cancel', outcome);
    const repo = new SupabaseTransferRepository(client);
    const transferId = asId<'StockTransferId'>(transfer.id);
    const created = await repo.create(
      {
        organizationId: FIXTURE_ORG,
        transferId,
        fromLocationId: LOCATION_MAIN,
        toLocationId: LOCATION_WAREHOUSE,
        notes: 'n',
        lines: [
          {
            variantId: VARIANT_TEA,
            productId: null,
            quantity: 3000n,
            batchId: null,
            serialNumbers: [],
          },
        ],
      },
      meta,
    );
    expect(created.ok && created.value.status).toBe('draft');
    const found = await repo.findById(FIXTURE_ORG, transferId);
    expect(found.ok && found.value?.lines[0]).toMatchObject({
      quantity: 3000n,
      received: 1000n,
      valueReceived: 6000n,
    });
    const page = await repo.list({
      organizationId: FIXTURE_ORG,
      status: null,
      locationId: null,
      branchIds: null,
      page: { limit: 1 },
    });
    expect(page.ok && page.value.nextCursor).not.toBeNull();
    expect(
      (await repo.dispatch({ organizationId: FIXTURE_ORG, transferId, expectedVersion: 1 }, meta))
        .ok,
    ).toBe(true);
    const received = await repo.receive(
      {
        organizationId: FIXTURE_ORG,
        transferId,
        receiptId: REF,
        lines: [
          {
            lineId: asId<'StockTransferLineId'>(transfer.lines[0]!.id),
            quantity: 1000n,
            serialNumbers: [],
          },
        ],
        expectedVersion: null,
      },
      meta,
    );
    expect(client.lastCall()?.args).toMatchObject({
      p_lines: [{ lineId: transfer.lines[0]!.id, quantityScaled: '1000' }],
    });
    expect(received.ok && received.value.replayed).toBe(true);
    expect(
      (
        await repo.cancel(
          { organizationId: FIXTURE_ORG, transferId, reason: 'x', expectedVersion: 2 },
          meta,
        )
      ).ok,
    ).toBe(true);
    const missing = await new SupabaseTransferRepository(
      new FakeInventoryClient().respondTo('inventory_get_transfer', null),
    ).findById(FIXTURE_ORG, transferId);
    expect(missing.ok && missing.value).toBeNull();
  });

  it('reads batches through RLS, expiring batches, serials and settings', async () => {
    const row = {
      id: '99999999-0000-4000-8000-000000000001',
      organization_id: FIXTURE_ORG,
      variant_id: VARIANT_TEA,
      batch_number: 'L1',
      expiry_date: '2026-06-30',
      manufactured_date: null,
      cost_minor: '100',
      created_at: at,
    };
    const client = new FakeInventoryClient()
      .respondToTables([row])
      .respondTo('inventory_expiring_batches', [
        {
          batchId: row.id,
          batchNumber: 'L1',
          variantId: VARIANT_TEA,
          productId: PRODUCT_TEA,
          productName: 'Masala Chai',
          variantName: null,
          locationId: LOCATION_MAIN,
          unit: 'pcs',
          quantityScaled: '2000',
          expiryDate: '2026-06-30',
          daysToExpiry: 90,
        },
      ])
      .respondTo('inventory_lookup_serial', {
        id: row.id,
        organizationId: FIXTURE_ORG,
        variantId: VARIANT_TEA,
        productId: PRODUCT_TEA,
        productName: 'Masala Chai',
        variantName: null,
        serial: 'S1',
        status: 'sold',
        locationId: null,
        batchId: null,
        movementId: MOVEMENT,
        updatedAt: at,
      })
      .respondTo('inventory_get_settings', {
        organizationId: FIXTURE_ORG,
        valuationMethod: 'fifo',
        allowNegativeStock: false,
        expiryAlertDays: 30,
        version: 3,
      })
      .respondTo('inventory_update_settings', {
        organizationId: FIXTURE_ORG,
        valuationMethod: 'fifo',
        allowNegativeStock: false,
        expiryAlertDays: 30,
        version: 4,
      });
    const batches = new SupabaseBatchRepository(client);
    const list = await batches.listForVariant(FIXTURE_ORG, VARIANT_TEA);
    expect(client.queries.at(-1)?.table).toBe('batches');
    expect(list.ok && list.value[0]).toMatchObject({ batchNumber: 'L1', unitCost: 100n });
    client.respondToTables(row);
    expect((await batches.findById(FIXTURE_ORG, asId<'BatchId'>(row.id))).ok).toBe(true);
    const expiring = await batches.expiring({
      organizationId: FIXTURE_ORG,
      days: 120,
      locationId: null,
      today: '2026-04-01',
      branchIds: null,
    });
    expect(expiring.ok && expiring.value[0]).toMatchObject({ quantity: 2000n, daysToExpiry: 90 });
    const serials = new SupabaseSerialRepository(client);
    expect((await serials.lookup(FIXTURE_ORG, ' S1 ')).ok).toBe(true);
    expect(client.lastCall()?.args).toMatchObject({ p_serial: 'S1', p_id: null });
    expect((await serials.findById(FIXTURE_ORG, asId<'SerialId'>(row.id))).ok).toBe(true);
    const settings = new SupabaseSettingsRepository(client);
    const current = await settings.get(FIXTURE_ORG);
    expect(current.ok && current.value.version).toBe(3);
    if (!current.ok) return;
    const saved = await settings.save(current.value, 3);
    expect(client.lastCall()?.args).toMatchObject({
      p_valuation_method: 'fifo',
      p_expected_version: 3,
    });
    expect(saved.ok && saved.value.version).toBe(4);
    const failing = new SupabaseBatchRepository(
      new FakeInventoryClient().respondToTables(null, { message: 'boom' }),
    );
    expect((await failing.listForVariant(FIXTURE_ORG, VARIANT_TEA)).ok).toBe(false);
    const notArray = new SupabaseBatchRepository(
      new FakeInventoryClient().respondToTables({ id: 1 }),
    );
    expect((await notArray.listForVariant(FIXTURE_ORG, VARIANT_TEA)).ok).toBe(false);
  });
});
