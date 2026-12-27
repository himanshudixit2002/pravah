import { Money, err, ok, type DomainError, type OrganizationId, type Result } from '@pravah/kernel';
import { EngagementErrors } from '../errors';
import { type CampaignId, type PrizeId } from '../ids';

export const GAMES = ['scratch_card', 'spin_wheel'] as const;
export type Game = (typeof GAMES)[number];

/** Odds are basis points of 10 000; every segment's share is shown on the wheel or card. */
export const ODDS_TOTAL_BP = 10_000;
export const MAX_SEGMENTS = 24;
export const SEGMENT_LABEL_MAX = 40;

/**
 * One slice of the wheel (or symbol of the card). A winning segment carries a prize from the catalog or
 * a voucher value; a losing segment carries neither.
 */
export interface InstantWinSegment {
  readonly label: string;
  readonly prizeId: PrizeId | null;
  readonly voucherValue: Money | null;
  readonly oddsBp: number;
}

export interface InstantWinConfigProps {
  readonly campaignId: CampaignId;
  readonly organizationId: OrganizationId;
  readonly game: Game;
  readonly segments: readonly InstantWinSegment[];
  /** Cost cap of everything won (voucher values and prize values). */
  readonly budget: Money;
  readonly spent: Money;
  /** Maximum plays for the campaign; `null` is unlimited. */
  readonly playsCap: number | null;
  readonly playsUsed: number;
  readonly isActive: boolean;
  readonly version: number;
}

export function isWinning(segment: InstantWinSegment): boolean {
  return segment.prizeId !== null || segment.voucherValue !== null;
}

function invalidConfig(reason: string): Result<never, DomainError> {
  return err(EngagementErrors.InstantWinConfigInvalid({ reason }));
}

/** Validates segments: odds sum to 10 000, a losing fallback exists, one reward per segment. */
export function validateSegments(
  segments: readonly InstantWinSegment[],
  currency: string,
): Result<InstantWinSegment[], DomainError> {
  if (segments.length < 2 || segments.length > MAX_SEGMENTS) {
    return invalidConfig(`2 to ${MAX_SEGMENTS} segments`);
  }
  let total = 0;
  const out: InstantWinSegment[] = [];
  for (const [index, s] of segments.entries()) {
    const label = s.label.trim();
    if (label.length === 0 || label.length > SEGMENT_LABEL_MAX) {
      return invalidConfig(`segment ${index} needs a label of 1-${SEGMENT_LABEL_MAX} characters`);
    }
    if (!Number.isInteger(s.oddsBp) || s.oddsBp < 0 || s.oddsBp > ODDS_TOTAL_BP) {
      return invalidConfig(`segment ${index} odds must be 0-${ODDS_TOTAL_BP} basis points`);
    }
    if (s.prizeId !== null && s.voucherValue !== null) {
      return invalidConfig(`segment ${index} awards either a prize or a voucher`);
    }
    if (s.voucherValue !== null) {
      if (!s.voucherValue.isPositive())
        return invalidConfig(`segment ${index} voucher must be positive`);
      if (s.voucherValue.currency.code !== currency) return invalidConfig('one currency per game');
    }
    total += s.oddsBp;
    out.push({ ...s, label });
  }
  if (total !== ODDS_TOTAL_BP)
    return invalidConfig(`odds add up to ${total}, not ${ODDS_TOTAL_BP}`);
  if (!out.some((s) => !isWinning(s) && s.oddsBp > 0)) {
    return invalidConfig('at least one losing segment with odds above zero is required');
  }
  return ok(out);
}

export interface InstantWinConfigInput {
  readonly campaignId: CampaignId;
  readonly organizationId: OrganizationId;
  readonly game: Game;
  readonly segments: readonly InstantWinSegment[];
  readonly budget: Money;
  readonly playsCap: number | null;
  readonly isActive: boolean;
}

/** New or replaced configuration; spend and plays used carry over from `previous`. */
export function configureInstantWin(
  input: InstantWinConfigInput,
  previous: InstantWinConfigProps | null,
): Result<InstantWinConfigProps, DomainError> {
  if (!input.budget.isPositive()) return invalidConfig('budget must be positive');
  const segments = validateSegments(input.segments, input.budget.currency.code);
  if (!segments.ok) return segments;
  if (input.playsCap !== null && (!Number.isInteger(input.playsCap) || input.playsCap < 1)) {
    return invalidConfig('plays cap must be a positive integer');
  }
  const spent = previous?.spent ?? Money.zero(input.budget.currency);
  if (spent.currency.code !== input.budget.currency.code)
    return invalidConfig('currency cannot change');
  if (input.budget.lessThan(spent)) return invalidConfig('budget is below what was already spent');
  return ok({
    campaignId: input.campaignId,
    organizationId: input.organizationId,
    game: input.game,
    segments: segments.value,
    budget: input.budget,
    spent,
    playsCap: input.playsCap,
    playsUsed: previous?.playsUsed ?? 0,
    isActive: input.isActive,
    version: (previous?.version ?? 0) + 1,
  });
}

export function budgetRemaining(config: InstantWinConfigProps): Money {
  return config.budget.subtract(config.spent);
}
