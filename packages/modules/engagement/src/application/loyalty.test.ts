import { asId, type Result } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { createEngagementTestKit } from '../infrastructure/test-kit';

const CAMPAIGN = '30000000-0000-4000-8000-000000000004';
const U1 = asId<'UserId'>('dddddddd-0000-4000-8000-000000000301');
const INV = (n: number) => `50000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const DAY = 86_400_000;
const inr = (amount: string) => ({ amount, currency: 'INR' });

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`${r.error.code} ${JSON.stringify(r.error.details)}`);
  return r.value;
}

async function setup(voidPolicy: 'reverse_full' | 'reverse_available' | 'keep' = 'reverse_full') {
  const kit = createEngagementTestKit();
  kit.subscribe();
  const owner = kit.owner();
  const program = must(
    await kit.module.useCases.configureLoyalty.execute(
      {
        earnRateBp: 100,
        visitPoints: 5,
        minSpend: inr('10000'),
        redeemValuePerPoint: inr('25'),
        minRedeemPoints: 10,
        tiers: [
          { key: 'silver', name: 'Silver', threshold: 0, earnMultiplierBp: 10_000, perks: [] },
          {
            key: 'gold',
            name: 'Gold',
            threshold: 100,
            earnMultiplierBp: 15_000,
            perks: ['Free delivery'],
          },
        ],
        expiryMonths: 6,
        voidPolicy,
        referral: {
          enabled: false,
          minQualifyingInvoice: inr('0'),
          maxReferralsPerReferrer: null,
          deviceReuseLimit: 2,
          velocityWindowDays: 30,
        },
        isActive: true,
      },
      owner,
    ),
  );
  const customerId = kit.customer('Rahul Sharma', { userId: U1 });
  return { kit, owner, program, customerId };
}

const balanceOf = async (kit: ReturnType<typeof createEngagementTestKit>, customerId: string) =>
  (await kit.deps.accounts.find(kit.organizationId, asId(customerId))).ok
    ? ((
        (await kit.deps.accounts.find(kit.organizationId, asId(customerId))) as {
          ok: true;
          value: { balance: number } | null;
        }
      ).value?.balance ?? 0)
    : -1;

describe('loyalty', () => {
  it('earns on issued invoices (rate, visit, tier), applies multipliers in either order, and changes tier', async () => {
    const { kit, customerId } = await setup();
    await kit.bus.publish([kit.events.invoiceIssued(INV(1), customerId, 1_000_000)]);
    expect(await balanceOf(kit, customerId)).toBe(105);
    // 105 lifetime points reach Gold at once: one evaluation, one change.
    expect(
      kit.bus.ofName('LoyaltyTierChanged').map((e) => [e.payload.fromTierKey, e.payload.toTierKey]),
    ).toEqual([[null, 'gold']]);
    // Redelivery and walk-in invoices earn nothing.
    await kit.bus.publish([
      kit.events.invoiceIssued(INV(1), customerId, 1_000_000),
      kit.events.invoiceIssued(INV(2), null, 500_000),
    ]);
    expect(await balanceOf(kit, customerId)).toBe(105);
    // Multiplier after the earn: the difference is credited once (2x of 15 tiered points at Gold → +15).
    await kit.bus.publish([kit.events.invoiceIssued(INV(3), customerId, 100_000)]);
    expect(await balanceOf(kit, customerId)).toBe(105 + 15 + 5);
    await kit.bus.publish([
      kit.events.rewardGranted({
        customerId,
        campaignId: CAMPAIGN,
        rewardType: 'points_multiplier',
        pointsMultiplierBasisPoints: '20000',
        sourceType: 'invoice',
        sourceId: INV(3),
      }),
    ]);
    expect(await balanceOf(kit, customerId)).toBe(125 + 15);
    // Multiplier before the earn: the earn uses it directly.
    await kit.bus.publish([
      kit.events.rewardGranted({
        customerId,
        campaignId: CAMPAIGN,
        rewardType: 'points_multiplier',
        pointsMultiplierBasisPoints: '20000',
        sourceType: 'invoice',
        sourceId: INV(4),
      }),
      kit.events.invoiceIssued(INV(4), customerId, 100_000),
    ]);
    expect(await balanceOf(kit, customerId)).toBe(140 + 30 + 5);
    const ledger = must(
      await kit.module.queries.listPointsLedger.execute({ customerId, limit: 100 }, kit.owner()),
    );
    let running = 0;
    for (const entry of [...ledger.items].reverse()) {
      running += entry.delta;
      expect(entry.balanceAfter).toBe(running);
    }
    expect(kit.bus.ofName('PointsEarned').length).toBe(ledger.items.length);
  });

  it('credits campaign points and takes them back on RewardRevoked; voids reverse base points per policy', async () => {
    const { kit, customerId } = await setup('reverse_full');
    await kit.bus.publish([
      kit.events.invoiceIssued(INV(10), customerId, 1_000_000),
      kit.events.rewardGranted({
        customerId,
        campaignId: CAMPAIGN,
        rewardType: 'points',
        points: 50,
        sourceType: 'invoice',
        sourceId: INV(10),
      }),
    ]);
    expect(await balanceOf(kit, customerId)).toBe(155);
    await kit.bus.publish([kit.events.invoiceVoided(INV(10), customerId)]);
    expect(await balanceOf(kit, customerId)).toBe(50);
    expect(kit.bus.ofName('PointsReversed')[0]?.payload).toMatchObject({
      points: 105,
      invoiceId: INV(10),
    });
    await kit.bus.publish([kit.events.rewardRevoked(CAMPAIGN, customerId, 50, INV(10))]);
    expect(await balanceOf(kit, customerId)).toBe(0);
    // Nothing left to revoke: a second revocation changes nothing.
    await kit.bus.publish([kit.events.rewardRevoked(CAMPAIGN, customerId, 50, INV(10))]);
    expect(await balanceOf(kit, customerId)).toBe(0);
  });

  it('keep policy leaves points; reverse_available never goes below zero', async () => {
    const keep = await setup('keep');
    await keep.kit.bus.publish([
      keep.kit.events.invoiceIssued(INV(20), keep.customerId, 1_000_000),
      keep.kit.events.invoiceVoided(INV(20), keep.customerId),
    ]);
    expect(await balanceOf(keep.kit, keep.customerId)).toBe(105);
    const avail = await setup('reverse_available');
    await avail.kit.bus.publish([
      avail.kit.events.invoiceIssued(INV(21), avail.customerId, 1_000_000),
    ]);
    must(
      await avail.kit.module.useCases.redeemPoints.execute(
        { customerId: avail.customerId, points: 100, idempotencyKey: 'redeem-key-1' },
        avail.owner,
      ),
    );
    await avail.kit.bus.publish([avail.kit.events.invoiceVoided(INV(21), avail.customerId)]);
    expect(await balanceOf(avail.kit, avail.customerId)).toBe(0);
  });

  it('redeems at the counter and at checkout, idempotently, with clear failures', async () => {
    const { kit, owner, customerId } = await setup();
    await kit.bus.publish([kit.events.invoiceIssued(INV(30), customerId, 2_000_000)]);
    const cashier = kit.member(['voucher.redeem']);
    const first = must(
      await kit.module.useCases.redeemPoints.execute(
        { customerId, points: 40, invoiceId: INV(31), idempotencyKey: 'pos-0001' },
        cashier,
      ),
    );
    expect(first).toMatchObject({
      points: 40,
      value: { amount: '1000', currency: 'INR' },
      balance: 165,
      replayed: false,
    });
    const replay = must(
      await kit.module.useCases.redeemPoints.execute(
        { customerId, points: 40, invoiceId: INV(31), idempotencyKey: 'pos-0001' },
        cashier,
      ),
    );
    expect(replay.replayed).toBe(true);
    expect(await balanceOf(kit, customerId)).toBe(165);
    const self = must(
      await kit.module.useCases.redeemPoints.execute(
        { organizationId: kit.organizationId, points: 15, idempotencyKey: 'checkout-1' },
        kit.user(U1),
      ),
    );
    expect(self.balance).toBe(150);
    const tooMany = await kit.module.useCases.redeemPoints.execute(
      { customerId, points: 1000, idempotencyKey: 'pos-0002' },
      cashier,
    );
    expect(!tooMany.ok && tooMany.error.code).toBe('POINTS_INSUFFICIENT');
    const tooFew = await kit.module.useCases.redeemPoints.execute(
      { customerId, points: 5, idempotencyKey: 'pos-0003' },
      cashier,
    );
    expect(!tooFew.ok && tooFew.error.code).toBe('POINTS_BELOW_MINIMUM');
    const viewer = await kit.module.useCases.redeemPoints.execute(
      { customerId, points: 10, idempotencyKey: 'pos-0004' },
      kit.member(['campaign.view']),
    );
    expect(viewer.ok).toBe(false);
    expect(kit.bus.ofName('PointsRedeemed')).toHaveLength(2);
    void owner;
  });

  it('expires lots oldest first from the job and summarises points for the customer', async () => {
    const { kit, owner, customerId } = await setup();
    await kit.bus.publish([kit.events.invoiceIssued(INV(40), customerId, 1_000_000)]);
    kit.clock.advance(60 * DAY);
    await kit.bus.publish([kit.events.invoiceIssued(INV(41), customerId, 500_000)]);
    // The first lot (earned on day 0) expires on day 181; on day 160 it is within the 30-day window.
    kit.clock.advance(100 * DAY);
    const summary = must(
      await kit.module.queries.getLoyaltySummary.execute(
        { organizationId: kit.organizationId },
        kit.user(U1),
      ),
    );
    expect(summary).toMatchObject({ balance: 185, tier: { key: 'gold' }, nextTier: null });
    expect(summary.expiringSoon.map((e) => e.points)).toEqual([105]);
    const refused = await kit.module.jobs.expirePoints.execute({}, owner);
    expect(!refused.ok && refused.error.code).toBe('FORBIDDEN');
    kit.clock.advance(25 * DAY);
    const report = must(await kit.module.jobs.expirePoints.execute({}, kit.worker()));
    expect(report).toEqual({ accounts: 1, entries: 1, points: 105 });
    expect(await balanceOf(kit, customerId)).toBe(80);
    expect(must(await kit.module.jobs.expirePoints.execute({}, kit.worker())).entries).toBe(0);
    const memberView = must(
      await kit.module.queries.getLoyaltySummary.execute(
        { organizationId: kit.organizationId, customerId },
        owner,
      ),
    );
    expect(memberView.balanceValue).toEqual({ amount: '2000', currency: 'INR' });
  });

  it('upgrades tiers from rewards and on demand, and validates the program', async () => {
    const { kit, owner, customerId } = await setup();
    await kit.bus.publish([
      kit.events.rewardGranted({
        customerId,
        campaignId: CAMPAIGN,
        rewardType: 'tier_upgrade',
        tierKey: 'gold',
      }),
    ]);
    expect(kit.bus.ofName('LoyaltyTierChanged').at(-1)?.payload).toMatchObject({
      toTierKey: 'gold',
      reason: 'reward',
    });
    await kit.bus.publish([
      kit.events.rewardGranted({
        customerId,
        campaignId: CAMPAIGN,
        rewardType: 'tier_upgrade',
        tierKey: 'diamond',
      }),
    ]);
    expect(kit.bus.reports.at(-1)?.allSucceeded).toBe(true);
    expect(must(await kit.module.useCases.evaluateTier.execute({ customerId }, owner))).toEqual({
      tierKey: 'gold',
      changed: false,
    });
    const program = must(await kit.module.queries.getLoyaltyProgram.execute({}, owner));
    const bad = await kit.module.useCases.configureLoyalty.execute(
      { ...program, earnRateBp: -1, expectedVersion: program.version },
      owner,
    );
    expect(bad.ok).toBe(false);
    const stale = await kit.module.useCases.configureLoyalty.execute(
      { ...program, expectedVersion: 0 },
      owner,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
  });
});
