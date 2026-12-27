import { Money, asId } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type LedgerEntryId } from '../ids';
import { addMonths } from '../validation';
import { LoyaltyAccount } from './account';
import { computeInvoicePoints, multiplierBonus, parseMultiplierBp } from './earn';
import { hasConsistentRunningBalance, type PointsLedgerEntry } from './ledger';
import {
  consume,
  expiredLots,
  expiringSoon,
  fifoOrder,
  remainingTotal,
  type PointsLot,
} from './lots';
import {
  DEFAULT_TIERS,
  configureProgram,
  defaultReferralSettings,
  pointsValue,
  type LoyaltyProgramInput,
  type VoidPolicy,
} from './program';
import { evaluateTier, tierForPoints, tierProgress } from './tiers';

const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const C1 = asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000001');
const C2 = asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000002');
const T0 = new Date('2026-01-01T00:00:00.000Z');
const inr = (minor: number) => Money.of(minor, 'INR');

const PROGRAM_INPUT: LoyaltyProgramInput = {
  organizationId: ORG,
  earnRateBp: 100,
  visitPoints: 5,
  minSpend: inr(10_000),
  redeemValuePerPoint: inr(25),
  minRedeemPoints: 10,
  tiers: DEFAULT_TIERS,
  expiryMonths: 12,
  voidPolicy: 'reverse_full',
  referral: defaultReferralSettings(),
  isActive: true,
};

function program() {
  const r = configureProgram(PROGRAM_INPUT, 0);
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}

let counter = 0;
const nextId = (): LedgerEntryId => {
  counter += 1;
  return asId(`e0000000-0000-4000-8000-${counter.toString(16).padStart(12, '0')}`);
};

function earn(
  account: LoyaltyAccount,
  points: number,
  at: Date,
  expiresAt: Date | null = addMonths(at, 12),
) {
  const r = account.credit({
    entryId: nextId(),
    kind: 'earn',
    points,
    sourceType: 'invoice',
    sourceId: null,
    sourceInvoiceId: null,
    expiresAt,
    now: at,
  });
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}

function lotsMatchBalance(account: LoyaltyAccount): boolean {
  return (
    remainingTotal(account.lots) === Math.max(account.balance, 0) &&
    account.lots.every((l) => l.remaining >= 0)
  );
}

describe('program configuration', () => {
  it('validates rates, tiers and referral settings, and values points', () => {
    const p = program();
    expect(p.version).toBe(1);
    expect(pointsValue(p, 40).amount).toBe(1_000n);
    expect(configureProgram({ ...PROGRAM_INPUT, earnRateBp: -1 }, 0).ok).toBe(false);
    expect(configureProgram({ ...PROGRAM_INPUT, expiryMonths: 0 }, 0).ok).toBe(false);
    expect(
      configureProgram({ ...PROGRAM_INPUT, redeemValuePerPoint: Money.of(1, 'USD') }, 0).ok,
    ).toBe(false);
    const dupThreshold = [...DEFAULT_TIERS, { ...DEFAULT_TIERS[1]!, key: 'gold2' }];
    expect(configureProgram({ ...PROGRAM_INPUT, tiers: dupThreshold }, 0).ok).toBe(false);
    const badKey = [{ ...DEFAULT_TIERS[0]!, key: 'Silver Tier' }];
    expect(configureProgram({ ...PROGRAM_INPUT, tiers: badKey }, 3)).toMatchObject({ ok: false });
  });
});

describe('earning rules', () => {
  it('earns per rupee, applies tier and invoice multipliers, adds visit points', () => {
    const p = program();
    expect(computeInvoicePoints(p, inr(150_000), null, null)).toMatchObject({
      ratePoints: 15,
      total: 20,
    });
    const gold = DEFAULT_TIERS[1]!;
    expect(computeInvoicePoints(p, inr(150_000), gold, 20_000)).toMatchObject({
      tieredPoints: 18,
      invoiceMultiplierBp: 20_000,
      total: 41,
    });
    expect(computeInvoicePoints(p, inr(9_999), null, null).total).toBe(0);
    expect(computeInvoicePoints({ ...p, isActive: false }, inr(150_000), null, null).total).toBe(0);
  });

  it('pays only the difference when a larger multiplier arrives late, and parses multipliers', () => {
    expect(multiplierBonus(18, 10_000, 20_000)).toBe(18);
    expect(multiplierBonus(18, 20_000, 15_000)).toBe(0);
    expect(multiplierBonus(7, 15_000, 20_000)).toBe(4);
    expect(parseMultiplierBp('20000')).toBe(20_000);
    expect(parseMultiplierBp('10000')).toBeNull();
    expect(parseMultiplierBp('2x')).toBeNull();
    expect(parseMultiplierBp(null)).toBeNull();
  });
});

describe('tiers', () => {
  it('picks the tier the points reach, honours reward floors and shows progress', () => {
    expect(tierForPoints(DEFAULT_TIERS, 2_499)?.key).toBe('silver');
    expect(tierForPoints(DEFAULT_TIERS, 2_500)?.key).toBe('gold');
    expect(evaluateTier(DEFAULT_TIERS, 100, 'gold')).toBe('gold');
    expect(evaluateTier(DEFAULT_TIERS, 12_000, 'gold')).toBe('platinum');
    expect(evaluateTier(DEFAULT_TIERS, 100, 'retired')).toBe('silver');
    expect(tierProgress(DEFAULT_TIERS, 1_250, 'silver')).toMatchObject({
      next: { key: 'gold' },
      pointsToNext: 1_250,
      progressBp: 5_000,
    });
    expect(tierProgress(DEFAULT_TIERS, 20_000, 'platinum')).toMatchObject({
      next: null,
      progressBp: 10_000,
    });
  });
});

describe('lots (FIFO)', () => {
  const lot = (
    id: string,
    remaining: number,
    expiresAt: string | null,
    createdAt = '2026-01-01T00:00:00.000Z',
  ): PointsLot => ({
    id: asId(id),
    points: remaining,
    remaining,
    expiresAt: expiresAt === null ? null : new Date(expiresAt),
    createdAt: new Date(createdAt),
  });

  it('spends the soonest-expiring lot first, never-expiring last, a targeted lot before all', () => {
    const lots = [
      lot('a', 10, null),
      lot('b', 10, '2027-06-01T00:00:00.000Z'),
      lot('c', 10, '2027-01-01T00:00:00.000Z'),
    ];
    expect(fifoOrder(lots).map((l) => l.id)).toEqual(['c', 'b', 'a']);
    expect(consume(lots, 15).consumed).toEqual([
      { lotId: 'c', points: 10 },
      { lotId: 'b', points: 5 },
    ]);
    expect(consume(lots, 12, asId('a')).consumed[0]).toEqual({ lotId: 'a', points: 10 });
    expect(consume(lots, 40).shortfall).toBe(10);
  });

  it('finds expired and soon-expiring lots', () => {
    const lots = [
      lot('a', 10, '2026-03-01T00:00:00.000Z'),
      lot('b', 0, '2026-02-01T00:00:00.000Z'),
      lot('c', 5, '2026-05-01T00:00:00.000Z'),
    ];
    const now = new Date('2026-03-01T00:00:00.000Z');
    expect(expiredLots(lots, now).map((l) => l.id)).toEqual(['a']);
    expect(expiringSoon(lots, now, new Date('2026-06-01T00:00:00.000Z')).map((l) => l.id)).toEqual([
      'c',
    ]);
  });
});

describe('LoyaltyAccount', () => {
  it('earns, redeems FIFO and expires the oldest lots first', () => {
    const account = LoyaltyAccount.open(ORG, C1, T0);
    earn(account, 100, T0);
    earn(account, 50, new Date('2026-03-01T00:00:00.000Z'));
    const redeemed = account.redeem({
      entryId: nextId(),
      points: 120,
      minRedeemPoints: 10,
      value: inr(3_000),
      invoiceId: null,
      reference: 'pos-1',
      now: new Date('2026-04-01T00:00:00.000Z'),
    });
    expect(redeemed.ok && redeemed.value.balanceAfter).toBe(30);
    const expired = account.expire(new Date('2027-01-02T00:00:00.000Z'), nextId);
    expect(expired).toHaveLength(0);
    const later = account.expire(new Date('2027-03-02T00:00:00.000Z'), nextId);
    expect(later.map((e) => e.delta)).toEqual([-30]);
    expect(account.balance).toBe(0);
    expect(account.pullEvents().map((e) => e.name)).toEqual([
      'PointsEarned',
      'PointsEarned',
      'PointsRedeemed',
      'PointsExpired',
    ]);
  });

  it('refuses redemptions below the minimum or above the balance', () => {
    const account = LoyaltyAccount.open(ORG, C1, T0);
    earn(account, 50, T0);
    const base = {
      entryId: nextId(),
      minRedeemPoints: 10,
      value: inr(0),
      invoiceId: null,
      reference: null,
      now: T0,
    };
    const small = account.redeem({ ...base, points: 5 });
    expect(!small.ok && small.error.code).toBe('POINTS_BELOW_MINIMUM');
    const big = account.redeem({ ...base, points: 51 });
    expect(!big.ok && big.error.code).toBe('POINTS_INSUFFICIENT');
  });

  it('reverses per policy: full may go negative and is repaid by later earnings', () => {
    const account = LoyaltyAccount.open(ORG, C1, T0);
    const credit = earn(account, 100, T0);
    account.redeem({
      entryId: nextId(),
      points: 80,
      minRedeemPoints: 0,
      value: inr(0),
      invoiceId: null,
      reference: null,
      now: T0,
    });
    const keep = account.reverse({
      entryId: nextId(),
      points: 100,
      lotId: credit.id,
      policy: 'keep',
      sourceInvoiceId: null,
      now: T0,
    });
    expect(keep.ok && keep.value).toBeNull();
    const capped = LoyaltyAccount.rehydrate(account.snapshot());
    const available = capped.reverse({
      entryId: nextId(),
      points: 100,
      lotId: credit.id,
      policy: 'reverse_available',
      sourceInvoiceId: null,
      now: T0,
    });
    expect(available.ok && available.value?.delta).toBe(-20);
    expect(capped.balance).toBe(0);
    const full = account.reverse({
      entryId: nextId(),
      points: 100,
      lotId: credit.id,
      policy: 'reverse_full',
      sourceInvoiceId: null,
      now: T0,
    });
    expect(full.ok && full.value?.balanceAfter).toBe(-80);
    earn(account, 100, T0);
    expect(account.balance).toBe(20);
    expect(lotsMatchBalance(account)).toBe(true);
  });

  it('keeps the running balance and the lots consistent through any sequence (property)', () => {
    const op = fc.oneof(
      fc.record({
        kind: fc.constant('earn' as const),
        points: fc.integer({ min: 1, max: 500 }),
        expires: fc.boolean(),
      }),
      fc.record({ kind: fc.constant('redeem' as const), points: fc.integer({ min: 1, max: 400 }) }),
      fc.record({
        kind: fc.constant('reverse' as const),
        points: fc.integer({ min: 1, max: 300 }),
        policy: fc.constantFrom<VoidPolicy>('reverse_full', 'reverse_available', 'keep'),
      }),
      fc.record({ kind: fc.constant('advance' as const), days: fc.integer({ min: 1, max: 200 }) }),
    );
    fc.assert(
      fc.property(fc.array(op, { maxLength: 40 }), (ops) => {
        const account = LoyaltyAccount.open(ORG, C1, T0);
        const entries: PointsLedgerEntry[] = [];
        let now = T0;
        let lastCredit: LedgerEntryId | null = null;
        for (const o of ops) {
          if (o.kind === 'earn') {
            const e = earn(account, o.points, now, o.expires ? addMonths(now, 6) : null);
            lastCredit = e.id;
            entries.push(e);
          } else if (o.kind === 'redeem') {
            const r = account.redeem({
              entryId: nextId(),
              points: o.points,
              minRedeemPoints: 0,
              value: inr(0),
              invoiceId: null,
              reference: null,
              now,
            });
            if (r.ok) entries.push(r.value);
            else expect(['POINTS_INSUFFICIENT', 'POINTS_BELOW_MINIMUM']).toContain(r.error.code);
          } else if (o.kind === 'reverse') {
            const r = account.reverse({
              entryId: nextId(),
              points: o.points,
              lotId: lastCredit,
              policy: o.policy,
              sourceInvoiceId: null,
              now,
            });
            if (r.ok && r.value) entries.push(r.value);
          } else {
            now = new Date(now.getTime() + o.days * 86_400_000);
            entries.push(...account.expire(now, nextId));
          }
          expect(lotsMatchBalance(account)).toBe(true);
          if (!ops.some((x) => x.kind === 'reverse' && x.policy === 'reverse_full')) {
            expect(account.balance).toBeGreaterThanOrEqual(0);
          }
        }
        expect(hasConsistentRunningBalance(entries)).toBe(true);
        expect(entries.at(-1)?.balanceAfter ?? 0).toBe(account.balance);
      }),
    );
  });

  it('upgrades the tier on reward floors and on points', () => {
    const p = program();
    const account = LoyaltyAccount.open(ORG, C1, T0);
    earn(account, 100, T0);
    account.applyTier(p.tiers, 'points', T0);
    expect(account.tierKey).toBe('silver');
    expect(account.upgradeTier('platinum', p.tiers, T0)).toEqual({ ok: true, value: true });
    expect(account.upgradeTier('diamond', p.tiers, T0).ok).toBe(false);
    earn(account, 3_000, T0);
    expect(account.applyTier(p.tiers, 'points', T0)).toBe(false);
    expect(
      account
        .pullEvents()
        .filter((e) => e.name === 'LoyaltyTierChanged')
        .map((e) => e.payload),
    ).toEqual([
      expect.objectContaining({ fromTierKey: null, toTierKey: 'silver', reason: 'points' }),
      expect.objectContaining({ fromTierKey: 'silver', toTierKey: 'platinum', reason: 'reward' }),
    ]);
  });

  it('folds a merged customer: transfers the balance, moves lots with their expiry, sums lifetime points', () => {
    const p = program();
    const survivor = LoyaltyAccount.open(ORG, C1, T0);
    const loser = LoyaltyAccount.open(ORG, C2, T0);
    earn(survivor, 2_000, T0);
    earn(loser, 700, T0, new Date('2026-06-01T00:00:00.000Z'));
    const moved = survivor.absorb(loser, { out: nextId(), in: nextId() }, p.tiers, T0);
    expect(moved.out?.delta).toBe(-700);
    expect(moved.in?.delta).toBe(700);
    expect([survivor.balance, loser.balance, survivor.lifetimePoints]).toEqual([2_700, 0, 2_700]);
    expect(survivor.tierKey).toBe('gold');
    expect(
      survivor.lots.some((l) => l.expiresAt?.toISOString() === '2026-06-01T00:00:00.000Z'),
    ).toBe(true);
    expect(loser.snapshot().mergedIntoCustomerId).toBe(C1);
    expect(lotsMatchBalance(survivor) && lotsMatchBalance(loser)).toBe(true);
  });

  it('folds a negative balance by trimming the lots it owes', () => {
    const survivor = LoyaltyAccount.open(ORG, C1, T0);
    const loser = LoyaltyAccount.open(ORG, C2, T0);
    earn(survivor, 100, T0);
    const credit = earn(loser, 50, T0);
    loser.redeem({
      entryId: nextId(),
      points: 50,
      minRedeemPoints: 0,
      value: inr(0),
      invoiceId: null,
      reference: null,
      now: T0,
    });
    loser.reverse({
      entryId: nextId(),
      points: 50,
      lotId: credit.id,
      policy: 'reverse_full',
      sourceInvoiceId: null,
      now: T0,
    });
    expect(loser.balance).toBe(-50);
    survivor.absorb(loser, { out: nextId(), in: nextId() }, [], T0);
    expect(survivor.balance).toBe(50);
    expect(lotsMatchBalance(survivor)).toBe(true);
    const empty = LoyaltyAccount.open(ORG, C2, T0);
    expect(survivor.absorb(empty, { out: nextId(), in: nextId() }, [], T0)).toEqual({
      out: null,
      in: null,
    });
  });
});
