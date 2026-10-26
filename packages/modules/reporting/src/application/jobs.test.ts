import { describe, expect, it } from 'vitest';
import { unsafeLocalDate } from '../domain/local-date';
import { key } from '../infrastructure/in-memory/database';
import { testUuid } from '../infrastructure/testing/events';
import { WORLD_ORG, createTestWorld } from '../infrastructure/testing/world';

const CAMPAIGN = testUuid('ca', 1);

describe('RefreshReadModelsUseCase', () => {
  it('runs in the service context only', async () => {
    const w = createTestWorld();
    const member = await w.module.useCases.refreshReadModels.execute({}, w.ctx());
    expect(!member.ok && member.error.code).toBe('FORBIDDEN');
    const aging = await w.module.useCases.snapshotAging.execute({}, w.ctx());
    expect(!aging.ok && aging.error.code).toBe('FORBIDDEN');
  });

  it('snapshots ageing, refreshes campaign attribution and the platform gauges', async () => {
    const w = createTestWorld();
    const e = w.events;
    await w.deliver(
      e.invoiceIssued({
        invoiceId: testUuid('d1', 1),
        issuedAt: '2026-07-01T06:30:00.000Z',
        dueAt: '2026-07-15T06:30:00.000Z',
      }),
      e.invoiceIssued({ invoiceId: testUuid('d1', 2), issuedAt: '2026-10-20T06:30:00.000Z' }),
      e.paymentRecorded(testUuid('d1', 2), 18_000),
      e.vendorBill(testUuid('bi', 1), [{ kind: 'expense', taxable: 7_000 }]),
      e.campaignActivated(CAMPAIGN),
      e.voucherRedeemed(CAMPAIGN, testUuid('c0', 1), { invoiceId: testUuid('d1', 2) }),
      e.subscriptionChanged('growth', 'active', '2026-10-01T00:00:00.000Z'),
    );
    const report = await w.module.useCases.refreshReadModels.execute({}, w.service());
    expect(report.ok && report.value).toMatchObject({
      day: '2026-10-26',
      agingSnapshots: 2,
      campaignsRefreshed: 1,
    });
    const receivable = w.db.agingSnapshots.get(key(WORLD_ORG, 'receivable', '2026-10-26', 'INR'));
    expect(receivable).toMatchObject({
      total: 218_000n,
      buckets: { '0_30': 100_000n, '31_60': 0n, '61_90': 0n, '90_plus': 118_000n },
      documentCount: 2,
    });
    expect(w.db.agingSnapshots.get(key(WORLD_ORG, 'payable', '2026-10-26', 'INR'))).toMatchObject({
      total: 7_000n,
      buckets: { '31_60': 7_000n },
    });
    expect(w.db.campaigns.get(CAMPAIGN)).toMatchObject({
      derived: { attributedRevenue: 118_000n, newCustomers: 0, returningCustomers: 1 },
      derivedAt: new Date('2026-10-26T06:30:00.000Z'),
    });
    expect(w.db.platformDays.get(unsafeLocalDate('2026-10-26'))).toMatchObject({
      campaignsActive: 1,
      mrr: 99_900n,
    });
  });

  it('prunes stock deltas a snapshot already contains or that are too old to matter', async () => {
    const w = createTestWorld();
    const product = testUuid('dd', 3);
    await w.deliver(
      w.events.stockAdjusted(product, 1_000, '2026-06-01T00:00:00.000Z'),
      w.events.stockAdjusted(product, 2_000, '2026-10-20T09:00:00.000Z'),
      w.events.stockLow(product, 1_000, 5_000, '2026-10-20T10:00:00.000Z'),
      w.events.stockAdjusted(product, 500, '2026-10-21T00:00:00.000Z'),
    );
    const report = await w.module.useCases.refreshReadModels.execute(
      { day: unsafeLocalDate('2026-10-26') },
      w.service(),
    );
    expect(report.ok && report.value.prunedStockDeltas).toBe(2);
    expect(w.db.stockDeltas.size).toBe(1);
    const snapshots = await w.module.useCases.snapshotAging.execute({}, w.service());
    expect(snapshots.ok && snapshots.value).toEqual({ day: '2026-10-26', snapshots: 0 });
  });
});
