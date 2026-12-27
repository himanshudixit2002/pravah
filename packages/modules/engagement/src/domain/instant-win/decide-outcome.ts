import { type Money, type RandomnessSource } from '@pravah/kernel';
import { type PrizeId } from '../ids';
import { ODDS_TOTAL_BP, isWinning, type InstantWinSegment } from './config';

/** The two random numbers behind an outcome; the SQL function re-derives the outcome from them. */
export interface OutcomeRolls {
  /** Uniform in [0, 10 000): picks the segment by cumulative odds. */
  readonly roll: number;
  /** Uniform in [0, 10 000): picks the losing segment when the rolled win is unaffordable. */
  readonly fallbackRoll: number;
}

/** What is left to give away at the moment of play. */
export interface PlayState {
  readonly budgetRemaining: Money;
  readonly prizeValues: ReadonlyMap<PrizeId, Money>;
  readonly prizeStock: ReadonlyMap<PrizeId, number>;
}

export interface InstantWinOutcome {
  readonly segmentIndex: number;
  readonly outcome: 'win' | 'lose';
  readonly prizeId: PrizeId | null;
  readonly voucherValue: Money | null;
  /** The rolled segment was a win the budget or stock could not cover. */
  readonly fellBack: boolean;
  /** What the win costs against the budget (zero for a loss). */
  readonly cost: Money | null;
}

export function rollOutcome(random: RandomnessSource): OutcomeRolls {
  return { roll: random.int(ODDS_TOTAL_BP), fallbackRoll: random.int(ODDS_TOTAL_BP) };
}

/** Index of the segment whose cumulative odds range contains `roll`. */
export function segmentForRoll(segments: readonly InstantWinSegment[], roll: number): number {
  let cumulative = 0;
  for (const [index, s] of segments.entries()) {
    cumulative += s.oddsBp;
    if (roll < cumulative) return index;
  }
  return segments.length - 1;
}

/** Losing segments weighted by their own odds, chosen by `fallbackRoll` scaled to their total. */
export function fallbackSegment(
  segments: readonly InstantWinSegment[],
  fallbackRoll: number,
): number {
  const losing = [...segments.entries()].filter(([, s]) => !isWinning(s) && s.oddsBp > 0);
  const total = losing.reduce((sum, [, s]) => sum + s.oddsBp, 0);
  const target = Math.floor((fallbackRoll * total) / ODDS_TOTAL_BP);
  let cumulative = 0;
  for (const [index, s] of losing) {
    cumulative += s.oddsBp;
    if (target < cumulative) return index;
  }
  return losing[losing.length - 1]?.[0] ?? 0;
}

/** Cost of awarding a segment now, or `null` when the budget or the prize stock cannot cover it. */
export function affordableCost(segment: InstantWinSegment, state: PlayState): Money | null {
  if (segment.voucherValue !== null) {
    return segment.voucherValue.lessThanOrEqual(state.budgetRemaining)
      ? segment.voucherValue
      : null;
  }
  if (segment.prizeId !== null) {
    const stock = state.prizeStock.get(segment.prizeId) ?? 0;
    const value = state.prizeValues.get(segment.prizeId);
    if (stock < 1 || value === undefined) return null;
    return value.lessThanOrEqual(state.budgetRemaining) ? value : null;
  }
  return null;
}

/**
 * Decides an instant-win outcome server-side at play time (the client only animates it). The rolled
 * segment wins when the remaining budget and stock cover it; otherwise the play falls back to a losing
 * segment, so the configured odds hold while there is something left and nothing is ever over-awarded.
 * Pure given the rolls: `engagement_play_instant_win` recomputes it under row locks.
 */
export function decideOutcome(
  segments: readonly InstantWinSegment[],
  state: PlayState,
  rolls: OutcomeRolls,
): InstantWinOutcome {
  const rolled = segmentForRoll(segments, rolls.roll);
  const segment = segments[rolled];
  if (segment && isWinning(segment)) {
    const cost = affordableCost(segment, state);
    if (cost !== null) {
      return {
        segmentIndex: rolled,
        outcome: 'win',
        prizeId: segment.prizeId,
        voucherValue: segment.voucherValue,
        fellBack: false,
        cost,
      };
    }
    return {
      segmentIndex: fallbackSegment(segments, rolls.fallbackRoll),
      outcome: 'lose',
      prizeId: null,
      voucherValue: null,
      fellBack: true,
      cost: null,
    };
  }
  return {
    segmentIndex: rolled,
    outcome: 'lose',
    prizeId: null,
    voucherValue: null,
    fellBack: false,
    cost: null,
  };
}
