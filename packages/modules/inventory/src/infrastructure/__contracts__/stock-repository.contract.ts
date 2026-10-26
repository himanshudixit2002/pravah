import { type OrganizationId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type OperationMeta } from '../../domain/operations';
import { type StockRepository } from '../../domain/ports';
import { type LocationId, type VariantId } from '../../domain/types';

/** What a `StockRepository` contract run needs: an adapter with one tracked variant at one location. */
export interface StockRepositoryFixture {
  readonly repository: StockRepository;
  readonly organizationId: OrganizationId;
  readonly locationId: LocationId;
  /** Tracked, no stock yet, catalog cost price set. */
  readonly variantId: VariantId;
  /** A fresh document id per call (receipts, invoices, orders). */
  readonly newId: () => string;
  readonly meta: OperationMeta;
}

/**
 * Behaviour every `StockRepository` adapter must show: receipts and issues are idempotent by
 * reference, issues cost what was received, the non-negative policy is the caller's ceiling,
 * reservations reduce what is available, returns bring back the original cost.
 */
export function stockRepositoryContract(
  factory: () => StockRepositoryFixture | Promise<StockRepositoryFixture>,
): void {
  it('receives, replays a repeated receipt and reports the level', async () => {
    const f = await factory();
    const reference = { type: 'opening' as const, id: f.newId() };
    const command = {
      organizationId: f.organizationId,
      locationId: f.locationId,
      reference,
      lines: [
        {
          variantId: f.variantId,
          productId: null,
          quantity: 5000n,
          unitCost: null,
          batchId: null,
          batch: null,
          serialNumbers: [],
        },
      ],
      receivedAt: null,
    };
    const first = await f.repository.receive(command, f.meta);
    expect(first.ok && first.value.replayed).toBe(false);
    const again = await f.repository.receive(command, f.meta);
    expect(again.ok && again.value.replayed).toBe(true);
    const level = await f.repository.findLevel(f.organizationId, f.variantId, f.locationId);
    expect(level.ok && level.value?.onHand).toBe(5000n);
  });

  it('issues at cost once per reference and refuses what a strict caller cannot take', async () => {
    const f = await factory();
    await f.repository.receive(
      {
        organizationId: f.organizationId,
        locationId: f.locationId,
        reference: { type: 'opening', id: f.newId() },
        lines: [
          {
            variantId: f.variantId,
            productId: null,
            quantity: 2000n,
            unitCost: null,
            batchId: null,
            batch: null,
            serialNumbers: [],
          },
        ],
        receivedAt: null,
      },
      f.meta,
    );
    const reference = { type: 'invoice' as const, id: f.newId() };
    const lines = [
      {
        variantId: f.variantId,
        productId: null,
        quantity: 1000n,
        batchId: null,
        serialNumbers: [],
      },
    ];
    const issued = await f.repository.issue(
      {
        organizationId: f.organizationId,
        locationId: f.locationId,
        reference,
        lines,
        allowNegative: null,
      },
      f.meta,
    );
    expect(issued.ok && issued.value.replayed).toBe(false);
    expect(issued.ok && issued.value.totalCost).toBeGreaterThanOrEqual(0n);
    const replay = await f.repository.issue(
      {
        organizationId: f.organizationId,
        locationId: f.locationId,
        reference,
        lines,
        allowNegative: null,
      },
      f.meta,
    );
    expect(replay.ok && replay.value.replayed).toBe(true);
    expect(replay.ok && replay.value.totalCost).toBe(issued.ok ? issued.value.totalCost : -1n);
    const strict = await f.repository.issue(
      {
        organizationId: f.organizationId,
        locationId: f.locationId,
        reference: { type: 'invoice', id: f.newId() },
        lines: [
          {
            variantId: f.variantId,
            productId: null,
            quantity: 9000n,
            batchId: null,
            serialNumbers: [],
          },
        ],
        allowNegative: false,
      },
      f.meta,
    );
    expect(!strict.ok && strict.error.code).toBe('INSUFFICIENT_STOCK');
  });

  it('reserves against available stock and releases idempotently', async () => {
    const f = await factory();
    await f.repository.receive(
      {
        organizationId: f.organizationId,
        locationId: f.locationId,
        reference: { type: 'opening', id: f.newId() },
        lines: [
          {
            variantId: f.variantId,
            productId: null,
            quantity: 3000n,
            unitCost: null,
            batchId: null,
            batch: null,
            serialNumbers: [],
          },
        ],
        receivedAt: null,
      },
      f.meta,
    );
    const reference = { type: 'order' as const, id: f.newId() };
    const held = await f.repository.reserve(
      {
        organizationId: f.organizationId,
        locationId: f.locationId,
        reference,
        lines: [{ variantId: f.variantId, productId: null, quantity: 2000n }],
        allowNegative: null,
      },
      f.meta,
    );
    expect(held.ok && held.value.lines.map((l) => l.status)).toEqual(['active']);
    const level = await f.repository.findLevel(f.organizationId, f.variantId, f.locationId);
    expect(level.ok && level.value?.available).toBe(1000n);
    const released = await f.repository.release(
      { organizationId: f.organizationId, reference },
      f.meta,
    );
    expect(released.ok && released.value.replayed).toBe(false);
    const twice = await f.repository.release(
      { organizationId: f.organizationId, reference },
      f.meta,
    );
    expect(twice.ok && twice.value.replayed).toBe(true);
  });

  it('returns an issue at its original cost and never more than was issued', async () => {
    const f = await factory();
    await f.repository.receive(
      {
        organizationId: f.organizationId,
        locationId: f.locationId,
        reference: { type: 'opening', id: f.newId() },
        lines: [
          {
            variantId: f.variantId,
            productId: null,
            quantity: 2000n,
            unitCost: null,
            batchId: null,
            batch: null,
            serialNumbers: [],
          },
        ],
        receivedAt: null,
      },
      f.meta,
    );
    const original = { type: 'invoice' as const, id: f.newId() };
    const issued = await f.repository.issue(
      {
        organizationId: f.organizationId,
        locationId: f.locationId,
        reference: original,
        lines: [
          {
            variantId: f.variantId,
            productId: null,
            quantity: 2000n,
            batchId: null,
            serialNumbers: [],
          },
        ],
        allowNegative: null,
      },
      f.meta,
    );
    const back = await f.repository.returnStock(
      {
        organizationId: f.organizationId,
        locationId: null,
        reference: { type: 'invoice_void', id: original.id },
        original,
        lines: null,
      },
      f.meta,
    );
    expect(back.ok && back.value.totalCost).toBe(issued.ok ? issued.value.totalCost : -1n);
    const more = await f.repository.returnStock(
      {
        organizationId: f.organizationId,
        locationId: null,
        reference: { type: 'credit_note', id: f.newId() },
        original,
        lines: [{ variantId: f.variantId, productId: null, quantity: 1000n, serialNumbers: [] }],
      },
      f.meta,
    );
    expect(!more.ok && more.error.code).toBe('INVENTORY_RETURN_EXCEEDS_ISSUE');
  });
}
