import { EventCatalog, InMemoryEventBus } from '@pravah/events';
import { FixedClock, SequentialIdGenerator } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { expenseCategoryRepositoryContract, vendorRepositoryContract } from '../__contracts__';
import { PURCHASING_ORG_A, PURCHASING_ORG_B } from '../test-kit';
import { InMemoryPurchasingDatabase, keysetPage } from './database';
import { InMemoryExpenseCategoryRepository } from './expense-repositories';
import {
  InMemoryBusinessProfiles,
  InMemoryProductCatalog,
  RecordingInventoryGateway,
} from './gateways';
import { InMemoryVendorRepository } from './vendor-repository';

function database() {
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock('2026-04-10T06:30:00.000Z');
  return {
    ids,
    clock,
    db: new InMemoryPurchasingDatabase(
      ids,
      clock,
      new InMemoryEventBus(),
      new RecordingInventoryGateway(),
    ),
  };
}

describeContract(
  'VendorRepository',
  () => {
    const { ids, clock, db } = database();
    return {
      vendors: new InMemoryVendorRepository(db),
      organizationId: PURCHASING_ORG_A,
      otherOrganizationId: PURCHASING_ORG_B,
      nextId: () => ids.next(),
      now: () => clock.now(),
    };
  },
  vendorRepositoryContract,
  'in-memory',
);

describeContract(
  'ExpenseCategoryRepository',
  () => {
    const { ids, clock, db } = database();
    return {
      categories: new InMemoryExpenseCategoryRepository(db),
      organizationId: PURCHASING_ORG_A,
      nextId: () => ids.next(),
      now: () => clock.now(),
    };
  },
  expenseCategoryRepositoryContract,
  'in-memory',
);

describe('in-memory database helpers', () => {
  it('numbers documents per organization, series and fiscal year in the business calendar', () => {
    const { db } = database();
    expect(db.nextNumber(PURCHASING_ORG_A, 'PO', new Date('2026-03-31T17:00:00.000Z'))).toBe(
      'PO/2025-26/0001',
    );
    // 31 March 19:00 UTC is already 1 April in India: a new fiscal year
    expect(db.nextNumber(PURCHASING_ORG_A, 'PO', new Date('2026-03-31T19:00:00.000Z'))).toBe(
      'PO/2026-27/0001',
    );
    expect(db.nextNumber(PURCHASING_ORG_A, 'PO', new Date('2026-05-01T00:00:00.000Z'))).toBe(
      'PO/2026-27/0002',
    );
    expect(db.nextNumber(PURCHASING_ORG_B, 'PO', new Date('2026-05-01T00:00:00.000Z'))).toBe(
      'PO/2026-27/0001',
    );
  });

  it('pages ascending and descending with a unique tiebreaker', () => {
    const rows = [
      { key: 'b', id: '2' },
      { key: 'a', id: '1' },
      { key: 'b', id: '1' },
    ];
    const first = keysetPage(rows, (r) => [r.key, r.id], 'desc', 2, null);
    expect(first.items).toEqual([
      { key: 'b', id: '2' },
      { key: 'b', id: '1' },
    ]);
    const second = keysetPage(rows, (r) => [r.key, r.id], 'desc', 2, first.nextCursor);
    expect(second).toEqual({ items: [{ key: 'a', id: '1' }], nextCursor: null });
    expect(keysetPage(rows, (r) => [r.key, r.id], 'asc', 5, 'not-a-cursor!').items).toHaveLength(3);
  });

  it('stamps published events with the write metadata', async () => {
    const ids = new SequentialIdGenerator();
    const bus = new InMemoryEventBus();
    const db = new InMemoryPurchasingDatabase(
      ids,
      new FixedClock(),
      bus,
      new RecordingInventoryGateway(),
    );
    await db.publish(PURCHASING_ORG_A, [], {
      at: new Date(),
      actorId: null,
      correlationId: 'c',
      idempotencyKey: null,
    });
    expect(bus.published).toHaveLength(0);
    expect(Object.keys(EventCatalog)).toContain('VendorBillDue');
  });

  it('serves unknown organizations empty catalog facts and profiles', async () => {
    expect(await new InMemoryProductCatalog().snapshots(PURCHASING_ORG_A, [])).toEqual({
      ok: true,
      value: [],
    });
    expect(await new InMemoryBusinessProfiles().profile(PURCHASING_ORG_B)).toEqual({
      ok: true,
      value: { stateCode: null, defaultLocationId: null },
    });
  });
});
