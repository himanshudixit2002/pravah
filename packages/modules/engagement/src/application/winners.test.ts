import { asId, type Result } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { createEngagementTestKit } from '../infrastructure/test-kit';

const CAMPAIGN = '30000000-0000-4000-8000-000000000002';
const DAY = 86_400_000;
const USERS = Array.from({ length: 4 }, (_, i) =>
  asId<'UserId'>(`dddddddd-0000-4000-8000-00000000010${i}`),
);

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`${r.error.code} ${JSON.stringify(r.error.details)}`);
  return r.value;
}

/** A completed draw: one prize tier with two winners and two alternates, four linked customers. */
async function completedDraw(stock = 2) {
  const kit = createEngagementTestKit();
  kit.subscribe();
  const owner = kit.owner();
  const uc = kit.module.useCases;
  const prize = must(
    await uc.createPrize.execute(
      {
        name: 'Smart watch',
        value: { amount: '250000', currency: 'INR' },
        costSource: 'inventory',
        productId: '50000000-0000-4000-8000-0000000000aa',
        fulfilmentMethods: ['pickup', 'delivery'],
        claimWindowDays: 7,
        stock,
      },
      owner,
    ),
  );
  const now = kit.clock.now().getTime();
  const draw = must(
    await uc.createDraw.execute(
      {
        campaignId: CAMPAIGN,
        name: 'Weekly draw',
        mode: 'manual',
        scheduledAt: new Date(now + DAY).toISOString(),
        compliance: {
          terms: 'T&C apply',
          jurisdiction: 'IN',
          eligibleRegions: [],
          minimumAge: null,
          freeEntryEnabled: false,
        },
        tiers: [{ tierNo: 1, name: 'Watch', prizeId: prize.id, winnerCount: 2, alternateCount: 2 }],
      },
      owner,
    ),
  );
  must(await uc.scheduleDraw.execute({ drawId: draw.id }, owner));
  const customers = USERS.map((userId, i) =>
    kit.customer(`Customer${i} Surname${i}`, { userId, phone: `+91987654320${i}` }),
  );
  for (const customerId of customers) {
    await kit.bus.publish([
      kit.events.rewardGranted({
        customerId,
        campaignId: CAMPAIGN,
        rewardType: 'draw_entries',
        drawEntries: 1,
      }),
    ]);
  }
  must(await uc.commitDraw.execute({ drawId: draw.id }, owner));
  must(await uc.runDraw.execute({ drawId: draw.id }, owner));
  const winners = must(
    await kit.module.queries.listWinners.execute({ drawId: draw.id }, owner),
  ).items;
  const userOf = (customerId: string) => USERS[customers.indexOf(asId(customerId))] ?? USERS[0];
  return { kit, owner, uc, prize, draw, winners, userOf };
}

describe('winner flow', () => {
  it('verify → claim → fulfil → deliver, emitting PrizeClaimed and PrizeFulfilled for accounting and inventory', async () => {
    const { kit, owner, uc, winners, userOf } = await completedDraw();
    expect(winners).toHaveLength(2);
    const w = winners[0];
    if (!w) throw new Error('no winner');
    const customer = kit.user(userOf(w.customerId) ?? USERS[0] ?? asId(''));
    const early = await uc.claimPrize.execute(
      {
        winnerId: w.id,
        claim: { method: 'pickup', pickupAt: '2026-11-03T10:00:00.000Z', branchId: null },
      },
      customer,
    );
    expect(!early.ok && early.error.code).toBe('INVALID_STATE_TRANSITION');
    must(await uc.verifyWinner.execute({ winnerId: w.id, decision: 'verify' }, owner));
    const stranger = kit.user(asId('dddddddd-0000-4000-8000-0000000009ff'));
    const notYours = await uc.claimPrize.execute(
      {
        winnerId: w.id,
        claim: { method: 'pickup', pickupAt: '2026-11-03T10:00:00.000Z', branchId: null },
      },
      stranger,
    );
    expect(notYours.ok).toBe(false);
    const claimed = must(
      await uc.claimPrize.execute(
        {
          winnerId: w.id,
          claim: {
            method: 'delivery',
            address: {
              line1: '12 MG Road',
              line2: null,
              city: 'Pune',
              stateCode: '27',
              pincode: '411001',
              phone: null,
            },
          },
        },
        customer,
      ),
    );
    expect(claimed).toMatchObject({ status: 'claimed', claimMethod: 'delivery' });
    must(
      await uc.startFulfilment.execute(
        { winnerId: w.id, carrier: ' Shiprocket ', trackingRef: 'SR123', note: '' },
        owner,
      ),
    );
    const delivered = must(await uc.markPrizeDelivered.execute({ winnerId: w.id }, owner));
    expect(delivered.status).toBe('delivered');
    expect(kit.bus.ofName('PrizeClaimed')[0]?.payload.fulfilmentMethod).toBe('delivery');
    expect(kit.bus.ofName('PrizeFulfilled')[0]?.payload).toMatchObject({
      costSource: 'inventory',
      productId: '50000000-0000-4000-8000-0000000000aa',
      value: { amount: '250000', currency: 'INR' },
    });
    const cashier = kit.member(['pos.use']);
    const forbidden = await uc.markPrizeDelivered.execute({ winnerId: w.id }, cashier);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
  });

  it('forfeits unclaimed prizes at the deadline and promotes the next alternate with a fresh window', async () => {
    const { kit, uc, winners } = await completedDraw();
    const refused = await kit.module.jobs.forfeitExpiredPrizes.execute({}, kit.owner());
    expect(!refused.ok && refused.error.code).toBe('FORBIDDEN');
    expect(must(await kit.module.jobs.forfeitExpiredPrizes.execute({}, kit.worker()))).toEqual({
      forfeited: 0,
      promoted: 0,
      returnedToStock: 0,
    });
    kit.clock.advance(8 * DAY);
    const report = must(await kit.module.jobs.forfeitExpiredPrizes.execute({}, kit.worker()));
    expect(report).toEqual({ forfeited: 2, promoted: 2, returnedToStock: 0 });
    const forfeits = kit.bus.ofName('PrizeForfeited').map((e) => e.payload);
    expect(forfeits.every((f) => f.reason === 'deadline' && f.replacementWinnerId !== null)).toBe(
      true,
    );
    const all = must(await kit.module.queries.listWinners.execute({}, kit.owner())).items;
    const fresh = all.filter((w) => w.status === 'notified');
    expect(fresh).toHaveLength(2);
    expect(fresh.every((w) => !winners.some((x) => x.id === w.id))).toBe(true);
    expect(new Date(fresh[0]?.claimDeadline ?? 0).getTime()).toBe(
      kit.clock.now().getTime() + 7 * DAY,
    );
    void uc;
  });

  it('disqualification without an alternate returns the unit to stock; the wall shows only masked, opted-in data', async () => {
    const { kit, owner, uc, prize, winners, userOf } = await completedDraw(2);
    // Promote both alternates first, then disqualify one of them: no alternate is left.
    for (const w of winners)
      must(
        await uc.verifyWinner.execute(
          { winnerId: w.id, decision: 'disqualify', reason: 'Duplicate identity' },
          owner,
        ),
      );
    const promoted = must(
      await kit.module.queries.listWinners.execute({ status: 'notified' }, owner),
    ).items;
    expect(promoted).toHaveLength(2);
    const last = promoted[0];
    if (!last) throw new Error('no promoted winner');
    const out = must(
      await uc.verifyWinner.execute(
        { winnerId: last.id, decision: 'disqualify', reason: 'Not a resident' },
        owner,
      ),
    );
    expect(out.status).toBe('forfeited');
    expect(kit.store.prizes.get(prize.id)?.stock).toBe(1);

    const remaining = promoted[1];
    if (!remaining) throw new Error('no second winner');
    const customer = kit.user(userOf(remaining.customerId) ?? asId(''));
    must(
      await uc.optInWinnerPhoto.execute(
        {
          winnerId: remaining.id,
          optIn: true,
          photoFileId: '60000000-0000-4000-8000-0000000000f1',
          testimonial: 'Thank you!',
        },
        customer,
      ),
    );
    const wall = must(await kit.module.queries.getWinnersWall.execute({ campaignId: CAMPAIGN }));
    expect(wall.items).toHaveLength(1);
    expect(wall.items[0]).toMatchObject({
      testimonial: 'Thank you!',
      drawName: 'Weekly draw',
      prizeName: 'Smart watch',
    });
    expect(wall.items[0]?.maskedName).toMatch(/^Customer\d S\.$/);
    expect(wall.items[0]?.maskedPhone).toMatch(/^\+91 98XXX XX20\d$/);
    const winnings = must(await kit.module.queries.listMyWinnings.execute({}, customer));
    expect(winnings.items[0]).toMatchObject({ status: 'notified', prizeName: 'Smart watch' });
  });
});
