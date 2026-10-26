import { CustomerMerged, EventDispatcher, InMemoryProcessedEventStore } from '@pravah/events';
import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { createPlatformAdminTestBed } from '../infrastructure/test-bed';
import { FOLD_MERGED_CUSTOMERS_HANDLER } from './handlers/fold-merged-customers';

const SURVIVOR = asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000001');
const LOSER = asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000002');

describe('CustomerMerged', () => {
  it('repoints the losers risk signals to the survivor, once per event', async () => {
    const bed = createPlatformAdminTestBed();
    const shop = bed.kit.business({ slug: 'chai-point' });
    const other = bed.kit.business({ slug: 'other-shop' });
    const moved = bed.kit.riskSignal({ organizationId: shop.id, customerId: LOSER });
    const elsewhere = bed.kit.riskSignal({ organizationId: other.id, customerId: LOSER });
    const processed = new InMemoryProcessedEventStore();
    const dispatcher = new EventDispatcher(bed.module.handlers, processed, bed.logger);
    const event = CustomerMerged.create(
      {
        organizationId: shop.id,
        survivorCustomerId: SURVIVOR,
        mergedCustomerIds: [LOSER, SURVIVOR],
      },
      {
        id: 'dddddddd-0000-4000-8000-000000000001',
        occurredAt: bed.clock.now(),
        organizationId: shop.id,
      },
    );
    const report = await dispatcher.dispatch(event);
    expect(report.outcomes).toEqual([
      { handlerName: FOLD_MERGED_CUSTOMERS_HANDLER, status: 'handled' },
    ]);
    expect(bed.db.riskSignals.get(moved.id)?.customerId).toBe(SURVIVOR);
    expect(bed.db.riskSignals.get(elsewhere.id)?.customerId).toBe(LOSER);
    const replay = await dispatcher.dispatch(event);
    expect(replay.outcomes[0]?.status).toBe('skipped_duplicate');
    const handler = bed.module.handlers[0];
    // the handler itself is idempotent too (a second delivery without the processed store)
    expect(await handler?.handle(event, { logger: bed.logger, attempt: 2 })).toEqual({
      ok: true,
      value: undefined,
    });
    expect(bed.db.riskSignals.get(moved.id)?.customerId).toBe(SURVIVOR);
  });

  it('does nothing when the survivor is the only id', async () => {
    const bed = createPlatformAdminTestBed();
    const shop = bed.kit.business({ slug: 'chai-point' });
    const signal = bed.kit.riskSignal({ organizationId: shop.id, customerId: SURVIVOR });
    const event = CustomerMerged.create(
      { organizationId: shop.id, survivorCustomerId: SURVIVOR, mergedCustomerIds: [SURVIVOR] },
      { id: 'dddddddd-0000-4000-8000-000000000002', occurredAt: bed.clock.now() },
    );
    expect(await bed.module.handlers[0]?.handle(event, { logger: bed.logger, attempt: 1 })).toEqual(
      { ok: true, value: undefined },
    );
    expect(bed.db.riskSignals.get(signal.id)?.customerId).toBe(SURVIVOR);
  });
});
