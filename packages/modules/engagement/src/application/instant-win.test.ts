import { asId, type Result } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { createEngagementTestKit } from '../infrastructure/test-kit';

const CAMPAIGN = '30000000-0000-4000-8000-000000000003';
const U1 = asId<'UserId'>('dddddddd-0000-4000-8000-000000000201');

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`${r.error.code} ${JSON.stringify(r.error.details)}`);
  return r.value;
}

async function setup(budget = '100000000', stock = 3) {
  const kit = createEngagementTestKit({ seed: 7 });
  kit.subscribe();
  const owner = kit.owner();
  const uc = kit.module.useCases;
  const prize = must(
    await uc.createPrize.execute(
      {
        name: 'Bluetooth speaker',
        value: { amount: '150000', currency: 'INR' },
        costSource: 'cash',
        fulfilmentMethods: ['pickup'],
        stock,
      },
      owner,
    ),
  );
  const config = must(
    await uc.configureInstantWin.execute(
      {
        campaignId: CAMPAIGN,
        game: 'spin_wheel',
        segments: [
          {
            label: '₹50 off',
            prizeId: null,
            voucherValue: { amount: '5000', currency: 'INR' },
            oddsBp: 3_000,
          },
          { label: 'Speaker', prizeId: prize.id, voucherValue: null, oddsBp: 3_000 },
          { label: 'Try again', prizeId: null, voucherValue: null, oddsBp: 4_000 },
        ],
        budget: { amount: budget, currency: 'INR' },
        playsCap: null,
        isActive: true,
      },
      owner,
    ),
  );
  const customerId = kit.customer('Rahul Sharma', { userId: U1 });
  return { kit, owner, uc, prize, config, customerId };
}

async function grantPlays(
  kit: ReturnType<typeof createEngagementTestKit>,
  customerId: string,
  count: number,
): Promise<string[]> {
  for (let i = 0; i < count; i++) {
    await kit.bus.publish([
      kit.events.rewardGranted({
        customerId,
        campaignId: CAMPAIGN,
        rewardType: 'instant_win_play',
      }),
    ]);
  }
  return must(await kit.module.queries.listMyPlays.execute({ limit: 100 }, kit.user(U1))).items.map(
    (p) => p.playId,
  );
}

describe('instant win', () => {
  it('decides on the server, records the outcome once and replays the same reveal', async () => {
    const { kit, uc, customerId } = await setup();
    const [playId] = await grantPlays(kit, customerId, 1);
    if (!playId) throw new Error('no play');
    const pending = await kit.module.queries.getPlayReveal.execute({ playId }, kit.user(U1));
    expect(!pending.ok && pending.error.code).toBe('INSTANT_WIN_PLAY_NOT_FOUND');
    const reveal = must(await uc.playInstantWin.execute({ playId }, kit.user(U1)));
    expect(reveal.segments.map((s) => s.label)).toEqual(['₹50 off', 'Speaker', 'Try again']);
    expect(reveal.winningSegmentIndex).toBeGreaterThanOrEqual(0);
    const twice = await uc.playInstantWin.execute({ playId }, kit.user(U1));
    expect(!twice.ok && twice.error.code).toBe('INSTANT_WIN_ALREADY_PLAYED');
    expect(must(await kit.module.queries.getPlayReveal.execute({ playId }, kit.user(U1)))).toEqual({
      ...reveal,
      prizeName: null,
    });
    expect(kit.bus.ofName('InstantWinPlayed')).toHaveLength(1);
    const stranger = await uc.playInstantWin.execute(
      { playId },
      kit.user(asId('dddddddd-0000-4000-8000-0000000002ff')),
    );
    expect(!stranger.ok && stranger.error.code).toBe('INSTANT_WIN_PLAY_NOT_FOUND');
  });

  it('never exceeds the budget or prize stock across many plays; prize wins create winners', async () => {
    const { kit, uc, prize, customerId } = await setup('20000', 2);
    const plays = await grantPlays(kit, customerId, 40);
    let wins = 0;
    for (const playId of plays) {
      const r = must(await uc.playInstantWin.execute({ playId }, kit.user(U1)));
      if (r.outcome === 'win') wins += 1;
    }
    const config = must(
      await kit.module.queries.getInstantWinConfig.execute({ campaignId: CAMPAIGN }, kit.owner()),
    );
    expect(BigInt(config.spent.amount)).toBeLessThanOrEqual(20_000n);
    expect(config.playsUsed).toBe(40);
    expect(kit.store.prizes.get(prize.id)?.stock).toBe(2);
    const vouchers = kit.bus.ofName('InstantWinVoucherWon');
    expect(vouchers.length).toBeLessThanOrEqual(4);
    expect(vouchers.length).toBe(wins);
    expect(BigInt(config.spent.amount)).toBe(BigInt(vouchers.length) * 5_000n);
  });

  it('awards a prize segment with stock and budget: one unit leaves stock, a winner is announced', async () => {
    const { kit, uc, prize, customerId } = await setup();
    const plays = await grantPlays(kit, customerId, 30);
    for (const playId of plays) must(await uc.playInstantWin.execute({ playId }, kit.user(U1)));
    const prizeWins = kit.bus
      .ofName('InstantWinPlayed')
      .filter((e) => e.payload.prizeId !== null).length;
    expect(prizeWins).toBeGreaterThan(0);
    expect(prizeWins).toBeLessThanOrEqual(3);
    expect(kit.store.prizes.get(prize.id)?.stock).toBe(3 - prizeWins);
    expect(kit.bus.ofName('WinnerAnnounced')).toHaveLength(prizeWins);
  });

  it('respects the plays cap, pause and configuration permissions', async () => {
    const { kit, owner, uc, config, customerId } = await setup();
    const capped = must(
      await uc.configureInstantWin.execute(
        {
          campaignId: CAMPAIGN,
          game: 'scratch_card',
          segments: config.segments,
          budget: config.budget,
          playsCap: 1,
          isActive: true,
          expectedVersion: config.version,
        },
        owner,
      ),
    );
    expect(capped.version).toBe(2);
    const [first, second] = await grantPlays(kit, customerId, 2);
    must(await uc.playInstantWin.execute({ playId: first ?? '' }, kit.user(U1)));
    const over = await uc.playInstantWin.execute({ playId: second ?? '' }, kit.user(U1));
    expect(!over.ok && over.error.code).toBe('INSTANT_WIN_PLAYS_CAP_REACHED');
    const viewer = await uc.configureInstantWin.execute(
      { ...capped, expectedVersion: 2 },
      kit.member(['campaign.view']),
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    kit.entitlements.deny('instant_win');
    const gated = await uc.configureInstantWin.execute({ ...capped, expectedVersion: 2 }, owner);
    expect(!gated.ok && gated.error.code).toBe('FEATURE_NOT_IN_PLAN');
  });
});
