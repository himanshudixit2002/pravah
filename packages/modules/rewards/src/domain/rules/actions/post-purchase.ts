import { Percentage, type FeatureKey } from '@pravah/kernel';
import { p, type Params } from '../params';
import { type ActionOutcome, type ActionStrategy } from '../registry';
import { formatMinor } from '../support';
import { INSTANT_WIN_GAMES, describe, type Facts, type InstantWinGame } from '../types';

export const TIER_KEY_PATTERN = '^[a-z0-9][a-z0-9_-]{0,39}$';
export const CODE_PREFIX_PATTERN = '^[A-Z0-9]{1,12}$';
export const DEFAULT_VOUCHER_VALID_DAYS = 30;

function exactlyOne(params: Params, a: string, b: string): readonly string[] {
  return params.has(a) === params.has(b) ? [`set exactly one of ${a} or ${b}`] : [];
}

/** Fixed count, or one step per `perAmount` of the purchase total, capped. */
function stepped(
  params: Params,
  facts: Facts,
  currency: string,
  fixed: string,
  perStep: number,
  max: string,
): number {
  const fixedCount = params.int(fixed);
  let count: number;
  if (fixedCount !== null) {
    count = fixedCount;
  } else {
    const per = params.money('perAmount', currency);
    const total = facts.purchase.total.amount;
    count = per !== null && per.isPositive() && total > 0n ? Number(total / per.amount) * perStep : 0;
  }
  const cap = params.int(max);
  return cap !== null ? Math.min(count, cap) : count;
}

/** Issue a voucher (value and/or gift) valid for `validDays`. */
export const issueVoucherAction: ActionStrategy = {
  params: {
    value: p.money(true),
    giftId: p.uuid(true),
    tierKey: p.text(TIER_KEY_PATTERN, 1, 40, true),
    validDays: p.int(1, 3650, true),
    codePrefix: p.text(CODE_PREFIX_PATTERN, 1, 12, true),
    codeLength: p.int(8, 24, true),
  },
  stage: 'post_purchase',
  features: (params): readonly FeatureKey[] =>
    params.has('giftId') ? ['vouchers', 'gifts'] : ['vouchers'],
  refine(params) {
    const value = params.money('value', 'INR');
    if (value === null && !params.has('giftId')) return ['set a value, a giftId or both'];
    if (value !== null && !value.isPositive()) return ['value must be positive'];
    return [];
  },
  apply(params, _facts, context): ActionOutcome {
    const value = params.money('value', context.currency);
    return {
      rewards: [
        {
          kind: 'voucher',
          value,
          giftId: params.text('giftId'),
          tierKey: params.text('tierKey'),
          validDays: params.int('validDays') ?? DEFAULT_VOUCHER_VALID_DAYS,
          codePrefix: params.text('codePrefix'),
          codeLength: params.int('codeLength'),
        },
      ],
      reason: describe(
        'action.issue_voucher.applied',
        value ? `Voucher worth ${formatMinor(value.amount, context.currency)}` : 'Gift voucher',
        { value: value?.amount.toString() ?? null, tierKey: params.text('tierKey') },
      ),
    };
  },
  describe(params) {
    const value = params.money('value', 'INR');
    const days = params.int('validDays') ?? DEFAULT_VOUCHER_VALID_DAYS;
    return describe(
      'action.issue_voucher',
      `${value ? `A ${formatMinor(value.amount, 'INR')} voucher` : 'A voucher'}${params.has('giftId') ? ' with a gift' : ''}, valid ${days} days`,
      {
        value: value?.amount.toString() ?? null,
        giftId: params.text('giftId'),
        tierKey: params.text('tierKey'),
        validDays: days,
      },
    );
  },
};

/** Lucky-draw entries: a fixed number, or one per `perAmount` spent (SPEC: one per ₹500). */
export const drawEntriesAction: ActionStrategy = {
  params: {
    entries: p.int(1, 1000, true),
    perAmount: p.money(true),
    maxEntries: p.int(1, 10_000, true),
    drawId: p.uuid(true),
  },
  stage: 'post_purchase',
  features: () => ['lucky_draws'],
  refine(params) {
    const issues = [...exactlyOne(params, 'entries', 'perAmount')];
    const per = params.money('perAmount', 'INR');
    if (per !== null && !per.isPositive()) issues.push('perAmount must be positive');
    return issues;
  },
  apply(params, facts, context) {
    const entries = stepped(params, facts, context.currency, 'entries', 1, 'maxEntries');
    if (entries <= 0) {
      return {
        rewards: [],
        reason: describe('action.draw_entries.none', 'The bill is below one entry'),
      };
    }
    return {
      rewards: [{ kind: 'draw_entries', entries, drawId: params.text('drawId') }],
      reason: describe('action.draw_entries.applied', `${entries} draw entries`, { entries }),
    };
  },
  describe(params) {
    const per = params.money('perAmount', 'INR');
    return describe(
      'action.draw_entries',
      per
        ? `One draw entry for every ${formatMinor(per.amount, 'INR')} spent`
        : `${params.int('entries') ?? 0} draw entries`,
      { entries: params.int('entries'), perAmount: per?.amount.toString() ?? null },
    );
  },
};

/** Loyalty points: fixed, or `pointsPerStep` per `perAmount` spent. */
export const grantPointsAction: ActionStrategy = {
  params: {
    points: p.int(1, 1_000_000, true),
    perAmount: p.money(true),
    pointsPerStep: p.int(1, 10_000, true),
    maxPoints: p.int(1, 10_000_000, true),
  },
  stage: 'post_purchase',
  features: () => ['loyalty'],
  refine(params) {
    const issues = [...exactlyOne(params, 'points', 'perAmount')];
    const per = params.money('perAmount', 'INR');
    if (per !== null && !per.isPositive()) issues.push('perAmount must be positive');
    return issues;
  },
  apply(params, facts, context) {
    const points = stepped(
      params,
      facts,
      context.currency,
      'points',
      params.int('pointsPerStep') ?? 1,
      'maxPoints',
    );
    if (points <= 0) {
      return { rewards: [], reason: describe('action.grant_points.none', 'No points for this bill') };
    }
    return {
      rewards: [{ kind: 'points', points }],
      reason: describe('action.grant_points.applied', `${points} points`, { points }),
    };
  },
  describe(params) {
    const per = params.money('perAmount', 'INR');
    return describe(
      'action.grant_points',
      per
        ? `${params.int('pointsPerStep') ?? 1} points for every ${formatMinor(per.amount, 'INR')} spent`
        : `${params.int('points') ?? 0} points`,
      { points: params.int('points'), perAmount: per?.amount.toString() ?? null },
    );
  },
};

/** Multiplies the points the loyalty program earns on this purchase (20000 bp = 2x). */
export const pointsMultiplierAction: ActionStrategy = {
  params: { basisPoints: p.int(10_001, 100_000) },
  stage: 'post_purchase',
  features: () => ['loyalty'],
  apply(params) {
    const basisPoints = params.int('basisPoints') ?? 10_000;
    return {
      rewards: [{ kind: 'points_multiplier', basisPoints }],
      reason: describe('action.points_multiplier.applied', 'Points multiplier', { basisPoints }),
    };
  },
  describe(params) {
    const pct = Percentage.fromBasisPoints(params.int('basisPoints') ?? 10_000);
    return describe('action.points_multiplier', `${pct.toDecimalString()}% of the usual points`, {
      basisPoints: params.int('basisPoints'),
    });
  },
};

/** Instant-win plays (scratch card or spin wheel); engagement decides the outcome server-side. */
export const instantWinPlayAction: ActionStrategy = {
  params: { game: p.enumOf(INSTANT_WIN_GAMES), plays: p.int(1, 10, true) },
  stage: 'post_purchase',
  features: () => ['instant_win'],
  apply(params) {
    const game: InstantWinGame = params.text('game') === 'spin_wheel' ? 'spin_wheel' : 'scratch_card';
    const plays = params.int('plays') ?? 1;
    return {
      rewards: [{ kind: 'instant_win_play', game, plays }],
      reason: describe('action.instant_win_play.applied', `${plays} ${game.replace('_', ' ')} play(s)`, {
        game,
        plays,
      }),
    };
  },
  describe: (params) =>
    describe(
      'action.instant_win_play',
      `${params.int('plays') ?? 1} ${(params.text('game') ?? 'scratch_card').replace('_', ' ')} play(s)`,
      { game: params.text('game'), plays: params.int('plays') ?? 1 },
    ),
};

/** Moves the customer to a loyalty tier (engagement applies it). */
export const tierUpgradeAction: ActionStrategy = {
  params: { tierKey: p.text(TIER_KEY_PATTERN, 1, 40) },
  stage: 'post_purchase',
  features: () => ['loyalty'],
  apply(params) {
    const tierKey = params.text('tierKey') ?? '';
    return {
      rewards: [{ kind: 'tier_upgrade', tierKey }],
      reason: describe('action.tier_upgrade.applied', `Upgrade to ${tierKey}`, { tierKey }),
    };
  },
  describe: (params) =>
    describe('action.tier_upgrade', `Upgrade to the ${params.text('tierKey') ?? ''} tier`, {
      tierKey: params.text('tierKey'),
    }),
};
