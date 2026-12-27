import { Money, err, ok, type DomainError, type OrganizationId, type Result } from '@pravah/kernel';
import { EngagementErrors } from '../errors';

/** A loyalty tier (Silver, Gold, Platinum by default): reached at `threshold` lifetime points. */
export interface LoyaltyTierDefinition {
  readonly key: string;
  readonly name: string;
  readonly threshold: number;
  /** Earn multiplier as basis points: 12 500 earns 1.25x. */
  readonly earnMultiplierBp: number;
  readonly perks: readonly string[];
}

/** What happens to points earned from an invoice that is later voided. */
export const VOID_POLICIES = ['reverse_full', 'reverse_available', 'keep'] as const;
export type VoidPolicy = (typeof VOID_POLICIES)[number];

export interface ReferralSettings {
  readonly enabled: boolean;
  /** The referred customer's first invoice must reach this total to qualify. */
  readonly minQualifyingInvoice: Money;
  readonly maxReferralsPerReferrer: number | null;
  /** More referrals than this from one device inside the window is device reuse. */
  readonly deviceReuseLimit: number;
  readonly velocityWindowDays: number;
}

export interface LoyaltyProgramProps {
  readonly organizationId: OrganizationId;
  /** Points per rupee as basis points: 100 earns 1 point per ₹100. */
  readonly earnRateBp: number;
  /** Flat points per qualifying invoice (a "visit"). */
  readonly visitPoints: number;
  /** Invoices below this total earn nothing. */
  readonly minSpend: Money;
  /** What one point is worth at redemption (paise per point). */
  readonly redeemValuePerPoint: Money;
  readonly minRedeemPoints: number;
  readonly tiers: readonly LoyaltyTierDefinition[];
  /** Months until earned points expire; `null` never. */
  readonly expiryMonths: number | null;
  readonly voidPolicy: VoidPolicy;
  readonly referral: ReferralSettings;
  readonly isActive: boolean;
  readonly version: number;
}

export const BASE_MULTIPLIER_BP = 10_000;
export const MAX_TIERS = 10;
export const TIER_KEY_PATTERN = /^[a-z][a-z0-9_]{1,29}$/;

export const DEFAULT_TIERS: readonly LoyaltyTierDefinition[] = [
  { key: 'silver', name: 'Silver', threshold: 0, earnMultiplierBp: 10_000, perks: [] },
  { key: 'gold', name: 'Gold', threshold: 2_500, earnMultiplierBp: 12_500, perks: [] },
  { key: 'platinum', name: 'Platinum', threshold: 10_000, earnMultiplierBp: 15_000, perks: [] },
];

export function defaultReferralSettings(currency = 'INR'): ReferralSettings {
  return {
    enabled: false,
    minQualifyingInvoice: Money.zero(currency),
    maxReferralsPerReferrer: null,
    deviceReuseLimit: 2,
    velocityWindowDays: 30,
  };
}

function bad(reason: string): Result<never, DomainError> {
  return err(EngagementErrors.LoyaltyProgramInvalid({ reason }));
}

function intIn(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

export function validateTierDefinitions(
  tiers: readonly LoyaltyTierDefinition[],
): Result<LoyaltyTierDefinition[], DomainError> {
  if (tiers.length > MAX_TIERS) return bad(`at most ${MAX_TIERS} tiers`);
  const sorted = [...tiers].sort((a, b) => a.threshold - b.threshold);
  const keys = new Set<string>();
  let previous = -1;
  for (const t of sorted) {
    if (!TIER_KEY_PATTERN.test(t.key)) return bad(`tier key "${t.key}" must be lower-case letters`);
    if (keys.has(t.key)) return bad(`tier key "${t.key}" appears twice`);
    keys.add(t.key);
    if (t.name.trim().length === 0 || t.name.trim().length > 40)
      return bad('tier names are 1-40 characters');
    if (!intIn(t.threshold, 0, 100_000_000)) return bad('thresholds are whole points');
    if (t.threshold === previous) return bad('two tiers cannot share a threshold');
    previous = t.threshold;
    if (!intIn(t.earnMultiplierBp, BASE_MULTIPLIER_BP, 5 * BASE_MULTIPLIER_BP)) {
      return bad('tier multipliers are between 1x and 5x');
    }
    if (t.perks.length > 20 || t.perks.some((p) => p.trim().length === 0 || p.length > 120)) {
      return bad('up to 20 perks of 1-120 characters');
    }
  }
  return ok(
    sorted.map((t) => ({ ...t, name: t.name.trim(), perks: t.perks.map((p) => p.trim()) })),
  );
}

export type LoyaltyProgramInput = Omit<LoyaltyProgramProps, 'version'>;

/** Validates and stamps a program configuration; `previousVersion` is 0 for a new program. */
export function configureProgram(
  input: LoyaltyProgramInput,
  previousVersion: number,
): Result<LoyaltyProgramProps, DomainError> {
  if (!intIn(input.earnRateBp, 0, 1_000_000)) return bad('earn rate is 0 to 100 points per rupee');
  if (!intIn(input.visitPoints, 0, 100_000)) return bad('visit points are 0 to 100000');
  const currency = input.minSpend.currency.code;
  if (input.minSpend.isNegative()) return bad('minimum spend cannot be negative');
  if (input.redeemValuePerPoint.currency.code !== currency) return bad('one currency per program');
  if (input.redeemValuePerPoint.isNegative()) return bad('point value cannot be negative');
  if (!intIn(input.minRedeemPoints, 0, 10_000_000))
    return bad('minimum redemption is whole points');
  if (input.expiryMonths !== null && !intIn(input.expiryMonths, 1, 120)) {
    return bad('points expire after 1 to 120 months');
  }
  const tiers = validateTierDefinitions(input.tiers);
  if (!tiers.ok) return tiers;
  const r = input.referral;
  if (r.minQualifyingInvoice.currency.code !== currency || r.minQualifyingInvoice.isNegative()) {
    return bad('referral minimum invoice uses the program currency');
  }
  if (r.maxReferralsPerReferrer !== null && !intIn(r.maxReferralsPerReferrer, 1, 100_000)) {
    return bad('referral limit is a positive number');
  }
  if (!intIn(r.deviceReuseLimit, 1, 1000) || !intIn(r.velocityWindowDays, 1, 365)) {
    return bad('device reuse limit and window must be positive');
  }
  return ok({ ...input, tiers: tiers.value, version: previousVersion + 1 });
}

/** Money value of `points` at the program's redemption rate. */
export function pointsValue(program: LoyaltyProgramProps, points: number): Money {
  return program.redeemValuePerPoint.multiplyRational(BigInt(points), 1n);
}
