import { EventCatalog } from '@pravah/events';
import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { adjustEvents, issueEvents, returnEvents, stockLowEvents } from './events';
import { mergeInflows, mergeOutflows, inflowCost, requireTracked } from './lines';
import { type LowStockAlert } from './low-stock';
import { type IssueOutcome, type ReturnOutcome } from './operations';
import { type PendingEvent } from './pending-event';
import {
  BATCH_EARLY,
  FIXTURE_ACTOR,
  FIXTURE_NOW,
  FIXTURE_ORG,
  LOCATION_MAIN,
  PRODUCT_TEA,
  VARIANT_RICE,
  VARIANT_TEA,
  aFacts,
  units,
} from './testing/fixtures';
import { type MovementId } from './types';

/** Every built payload must satisfy the catalog schema the SQL functions also follow. */
function expectValid(events: readonly PendingEvent[]) {
  for (const event of events) {
    expect(EventCatalog[event.name].schema.safeParse(event.payload).success).toBe(true);
  }
}

const movementId = asId<'StockMovementId'>('ffffffff-0000-4000-8000-0000000000aa') as MovementId;
const alert: LowStockAlert = {
  id: asId<'LowStockAlertId'>('abababab-0000-4000-8000-000000000001'),
  organizationId: FIXTURE_ORG,
  variantId: VARIANT_TEA,
  productId: PRODUCT_TEA,
  locationId: LOCATION_MAIN,
  unit: 'pcs',
  onHandAtAlert: units(2),
  reorderLevelAtAlert: units(5),
  alertedAt: FIXTURE_NOW,
  clearedAt: null,
};
const issue: IssueOutcome = {
  organizationId: FIXTURE_ORG,
  reference: { type: 'invoice', id: '44444444-0000-4000-8000-000000000001' },
  locationId: LOCATION_MAIN,
  replayed: false,
  currency: 'INR',
  lines: [
    {
      variantId: VARIANT_TEA,
      productId: PRODUCT_TEA,
      unit: 'pcs',
      quantity: units(3),
      tracked: true,
      unitCost: 2000n,
      totalCost: 6000n,
      allocations: [{ batchId: null, quantity: units(3), totalCost: 6000n, movementId }],
    },
    {
      variantId: VARIANT_RICE,
      productId: PRODUCT_TEA,
      unit: 'kg',
      quantity: units(1),
      tracked: false,
      unitCost: 0n,
      totalCost: 0n,
      allocations: [],
    },
  ],
  totalCost: 6000n,
  alerts: [alert],
};

describe('event builders', () => {
  it('publishes InventoryIssued for tracked lines only, plus StockLow per opened alert', () => {
    const events = issueEvents(issue);
    expect(events.map((e) => e.name)).toEqual(['InventoryIssued', 'StockLow']);
    expect(events[0]?.payload).toMatchObject({
      sourceType: 'invoice',
      totalCost: { amount: '6000', currency: 'INR' },
      lines: [{ variantId: VARIANT_TEA, quantity: { scaled: '3000', unit: 'pcs' } }],
    });
    expectValid(events);
    expect(issueEvents({ ...issue, replayed: true })).toEqual([]);
    expect(issueEvents({ ...issue, lines: [issue.lines[1]!], alerts: [] })).toEqual([]);
  });

  it('publishes one StockAdjusted per movement with the reason', () => {
    const events = adjustEvents({
      organizationId: FIXTURE_ORG,
      adjustmentId: '55555555-0000-4000-8000-000000000001',
      locationId: LOCATION_MAIN,
      replayed: false,
      reason: 'Damaged in rain',
      movements: [
        {
          id: movementId,
          organizationId: FIXTURE_ORG,
          locationId: LOCATION_MAIN,
          variantId: VARIANT_TEA,
          productId: PRODUCT_TEA,
          type: 'damage',
          quantity: -units(2),
          unit: 'pcs',
          unitCost: 1000n,
          totalCost: 2000n,
          currency: 'INR',
          reason: 'Damaged in rain',
          reference: { type: 'adjustment', id: '55555555-0000-4000-8000-000000000001' },
          related: null,
          batchId: BATCH_EARLY,
          serialNumbers: [],
          occurredAt: FIXTURE_NOW,
          createdBy: FIXTURE_ACTOR,
        },
      ],
      alerts: [],
    });
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({
      delta: { scaled: '-2000' },
      reason: 'Damaged in rain',
    });
    expectValid(events);
  });

  it('publishes InventoryReturned with the original reference', () => {
    const outcome: ReturnOutcome = {
      organizationId: FIXTURE_ORG,
      reference: { type: 'credit_note', id: '44444444-0000-4000-8000-000000000009' },
      original: issue.reference,
      replayed: false,
      currency: 'INR',
      lines: [
        {
          variantId: VARIANT_TEA,
          productId: PRODUCT_TEA,
          unit: 'pcs',
          locationId: LOCATION_MAIN,
          quantity: units(1),
          unitCost: 2000n,
          totalCost: 2000n,
          allocations: [],
        },
      ],
      totalCost: 2000n,
    };
    const events = returnEvents(outcome);
    expect(events[0]?.payload).toMatchObject({
      originalSourceType: 'invoice',
      sourceType: 'credit_note',
    });
    expectValid(events);
    expect(returnEvents({ ...outcome, lines: [] })).toEqual([]);
    expect(returnEvents({ ...outcome, replayed: true })).toEqual([]);
  });

  it('turns opened alerts into StockLow', () => {
    expectValid(stockLowEvents([alert]));
    expect(stockLowEvents([alert])[0]?.payload.reorderLevel).toEqual({
      scaled: '5000',
      unit: 'pcs',
    });
  });
});

describe('line merging', () => {
  it('merges outflows of the same variant and batch and sorts them for locking', () => {
    const tea = aFacts();
    const rice = aFacts({ variantId: VARIANT_RICE });
    const merged = mergeOutflows([
      { facts: tea, quantity: units(1), batchId: null, serialNumbers: [] },
      { facts: rice, quantity: units(2), batchId: null, serialNumbers: [] },
      { facts: tea, quantity: units(2), batchId: null, serialNumbers: [] },
    ]);
    expect(merged.ok && merged.value.map((l) => [l.facts.variantId, l.quantity])).toEqual([
      [VARIANT_TEA, units(3)],
      [VARIANT_RICE, units(2)],
    ]);
    const serials = mergeOutflows([
      { facts: tea, quantity: units(2), batchId: null, serialNumbers: ['A'] },
    ]);
    expect(serials.ok).toBe(false);
  });

  it('merges inflows by adding values and re-deriving the unit cost', () => {
    const tea = aFacts();
    const merged = mergeInflows([
      {
        facts: tea,
        quantity: units(1),
        unitCost: 1000n,
        value: 1000n,
        batchId: null,
        serialNumbers: [],
      },
      {
        facts: tea,
        quantity: units(1),
        unitCost: 2000n,
        value: 2000n,
        batchId: null,
        serialNumbers: [],
      },
    ]);
    expect(merged.ok && merged.value[0]).toMatchObject({
      quantity: units(2),
      value: 3000n,
      unitCost: 1500n,
    });
    expect(inflowCost(tea, units(2), null)).toEqual({ unitCost: 6000n, value: 12000n });
    expect(inflowCost(aFacts({ costPrice: null }), units(2), null)).toEqual({
      unitCost: 0n,
      value: 0n,
    });
    expect(requireTracked(aFacts({ tracked: false })).ok).toBe(false);
  });
});
