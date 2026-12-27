import { Money, SeededRandomnessSource, asId } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type PrizeId } from '../ids';
import {
  budgetRemaining,
  configureInstantWin,
  validateSegments,
  type InstantWinSegment,
} from './config';
import {
  decideOutcome,
  fallbackSegment,
  rollOutcome,
  segmentForRoll,
  type PlayState,
} from './decide-outcome';
import { InstantWinPlay } from './play';

const PRIZE = asId<'PrizeId'>('10000000-0000-4000-8000-000000000001');
const inr = (minor: number) => Money.of(minor, 'INR');

const WHEEL: InstantWinSegment[] = [
  { label: '₹50 off', prizeId: null, voucherValue: inr(5_000), oddsBp: 2_000 },
  { label: 'Watch', prizeId: PRIZE, voucherValue: null, oddsBp: 500 },
  { label: 'Try again', prizeId: null, voucherValue: null, oddsBp: 5_000 },
  { label: 'Better luck', prizeId: null, voucherValue: null, oddsBp: 2_500 },
];

const rich = (): PlayState => ({
  budgetRemaining: inr(1_000_000_000),
  prizeValues: new Map<PrizeId, Money>([[PRIZE, inr(150_000)]]),
  prizeStock: new Map<PrizeId, number>([[PRIZE, 1_000_000]]),
});

describe('instant-win configuration', () => {
  it('needs odds that add up to 100% and a losing fallback', () => {
    expect(validateSegments(WHEEL, 'INR').ok).toBe(true);
    const short = validateSegments(
      [
        { ...WHEEL[0]!, oddsBp: 9_000 },
        { ...WHEEL[2]!, oddsBp: 500 },
      ],
      'INR',
    );
    expect(!short.ok && short.error.code).toBe('INSTANT_WIN_CONFIG_INVALID');
    const allWins = validateSegments(
      [
        { ...WHEEL[0]!, oddsBp: 5_000 },
        { ...WHEEL[1]!, oddsBp: 5_000 },
      ],
      'INR',
    );
    expect(allWins.ok).toBe(false);
    const both = validateSegments(
      [
        { ...WHEEL[1]!, voucherValue: inr(10), oddsBp: 5_000 },
        { ...WHEEL[2]!, oddsBp: 5_000 },
      ],
      'INR',
    );
    expect(both.ok).toBe(false);
  });

  it('keeps spend and plays used when the configuration is replaced', () => {
    const first = configureInstantWin(
      {
        campaignId: asId('c1'),
        organizationId: asId('o1'),
        game: 'spin_wheel',
        segments: WHEEL,
        budget: inr(100_000),
        playsCap: 10,
        isActive: true,
      },
      null,
    );
    if (!first.ok) throw new Error(first.error.code);
    const spent = { ...first.value, spent: inr(60_000), playsUsed: 4 };
    const second = configureInstantWin({ ...first.value, budget: inr(50_000) }, spent);
    expect(!second.ok && second.error.details.reason).toMatch(/below/);
    const third = configureInstantWin({ ...first.value, budget: inr(80_000) }, spent);
    expect(
      third.ok && [third.value.version, third.value.playsUsed, budgetRemaining(third.value).amount],
    ).toEqual([2, 4, 20_000n]);
  });
});

describe('decideOutcome', () => {
  it('maps rolls to segments by cumulative odds', () => {
    expect([0, 1_999, 2_000, 2_499, 2_500, 9_999].map((r) => segmentForRoll(WHEEL, r))).toEqual([
      0, 0, 1, 1, 2, 3,
    ]);
    expect([0, 6_666, 6_667, 9_999].map((r) => fallbackSegment(WHEEL, r))).toEqual([2, 2, 3, 3]);
  });

  it('respects the configured odds statistically (seeded, chi-square bound)', () => {
    const random = new SeededRandomnessSource(7);
    const counts = [0, 0, 0, 0];
    const plays = 20_000;
    for (let i = 0; i < plays; i++) {
      const o = decideOutcome(WHEEL, rich(), rollOutcome(random));
      counts[o.segmentIndex] = (counts[o.segmentIndex] ?? 0) + 1;
    }
    const expected = WHEEL.map((s) => (plays * s.oddsBp) / 10_000);
    const chi = counts.reduce(
      (sum, c, i) => sum + (c - (expected[i] ?? 0)) ** 2 / (expected[i] ?? 1),
      0,
    );
    // 3 degrees of freedom: 16.27 is the p = 0.001 critical value.
    expect(chi).toBeLessThan(16.27);
  });

  it('falls back to a losing segment when the budget or stock cannot cover the win', () => {
    const broke = { ...rich(), budgetRemaining: inr(4_999) };
    const voucher = decideOutcome(WHEEL, broke, { roll: 100, fallbackRoll: 9_000 });
    expect(voucher).toMatchObject({ outcome: 'lose', fellBack: true, segmentIndex: 3, cost: null });
    const noStock = { ...rich(), prizeStock: new Map<PrizeId, number>() };
    expect(decideOutcome(WHEEL, noStock, { roll: 2_100, fallbackRoll: 0 })).toMatchObject({
      outcome: 'lose',
      segmentIndex: 2,
    });
    const win = decideOutcome(WHEEL, rich(), { roll: 2_100, fallbackRoll: 0 });
    expect(win).toMatchObject({ outcome: 'win', prizeId: PRIZE, cost: inr(150_000) });
  });

  it('never awards more than the budget or the prize stock (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 200_000 }),
        fc.integer({ min: 0, max: 5 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.integer({ min: 20, max: 300 }),
        (budget, stock, seed, plays) => {
          const random = new SeededRandomnessSource(seed);
          let remaining = inr(budget);
          let left = stock;
          let spent = inr(0);
          for (let i = 0; i < plays; i++) {
            const state: PlayState = {
              budgetRemaining: remaining,
              prizeValues: new Map<PrizeId, Money>([[PRIZE, inr(150_000)]]),
              prizeStock: new Map<PrizeId, number>([[PRIZE, left]]),
            };
            const o = decideOutcome(WHEEL, state, rollOutcome(random));
            if (o.cost !== null) {
              remaining = remaining.subtract(o.cost);
              spent = spent.add(o.cost);
            }
            if (o.prizeId !== null) left -= 1;
            expect(remaining.isNegative()).toBe(false);
            expect(left).toBeGreaterThanOrEqual(0);
          }
          expect(spent.amount).toBeLessThanOrEqual(BigInt(budget));
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe('InstantWinPlay', () => {
  it('plays once, records the rolls and reveals the stopping segment', () => {
    const play = InstantWinPlay.grant({
      id: asId('70000000-0000-4000-8000-000000000001'),
      organizationId: asId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
      campaignId: asId('30000000-0000-4000-8000-000000000001'),
      customerId: asId('cccccccc-0000-4000-8000-000000000001'),
      grantRef: 'grant-1',
      now: new Date('2026-11-01T00:00:00.000Z'),
    });
    expect(play.reveal()).toBeNull();
    const outcome = decideOutcome(WHEEL, rich(), { roll: 10, fallbackRoll: 10 });
    const at = new Date('2026-11-02T00:00:00.000Z');
    expect(
      play.play('spin_wheel', WHEEL, outcome, { roll: 10, fallbackRoll: 10 }, null, at).ok,
    ).toBe(true);
    const again = play.play('spin_wheel', WHEEL, outcome, { roll: 10, fallbackRoll: 10 }, null, at);
    expect(!again.ok && again.error.code).toBe('INSTANT_WIN_ALREADY_PLAYED');
    expect(play.reveal()).toMatchObject({
      winningSegmentIndex: 0,
      outcome: 'win',
      game: 'spin_wheel',
      segments: [
        { label: '₹50 off', isWinning: true },
        { label: 'Watch', isWinning: true },
        { label: 'Try again', isWinning: false },
        { label: 'Better luck', isWinning: false },
      ],
    });
    expect(play.pullEvents().map((e) => e.name)).toEqual([
      'InstantWinPlayed',
      'InstantWinVoucherWon',
    ]);
  });
});
