import { type Money } from '@pravah/kernel';
import {
  BASE_MULTIPLIER_BP,
  type LoyaltyProgramProps,
  type LoyaltyTierDefinition,
} from './program';

/** How the points of one invoice were computed; stored with the ledger entry ("why these points?"). */
export interface EarnBreakdown {
  /** Points from the earn rate, before any multiplier. */
  readonly ratePoints: number;
  readonly tierMultiplierBp: number;
  /** Rate points after the tier multiplier: the base later invoice multipliers apply to. */
  readonly tieredPoints: number;
  /** The largest multiplier a reward granted for this invoice (10 000 when none). */
  readonly invoiceMultiplierBp: number;
  readonly visitPoints: number;
  readonly total: number;
}

const ZERO: EarnBreakdown = {
  ratePoints: 0,
  tierMultiplierBp: BASE_MULTIPLIER_BP,
  tieredPoints: 0,
  invoiceMultiplierBp: BASE_MULTIPLIER_BP,
  visitPoints: 0,
  total: 0,
};

function applyBp(points: number, bp: number): number {
  return Number((BigInt(points) * BigInt(bp)) / BigInt(BASE_MULTIPLIER_BP));
}

/**
 * Points for an issued invoice: `floor(total in rupees x rate)`, times the tier multiplier, times the
 * largest invoice multiplier a campaign granted, plus the flat visit points. Every step rounds down in
 * integer arithmetic, so the same invoice always earns the same points.
 */
export function computeInvoicePoints(
  program: LoyaltyProgramProps,
  invoiceTotal: Money,
  tier: LoyaltyTierDefinition | null,
  invoiceMultiplierBp: number | null,
): EarnBreakdown {
  if (!program.isActive) return ZERO;
  if (invoiceTotal.currency.code !== program.minSpend.currency.code) return ZERO;
  if (!invoiceTotal.isPositive() || invoiceTotal.lessThan(program.minSpend)) return ZERO;
  const factor = invoiceTotal.currency.minorUnitFactor;
  const ratePoints = Number(
    (invoiceTotal.amount * BigInt(program.earnRateBp)) / (factor * BigInt(BASE_MULTIPLIER_BP)),
  );
  const tierMultiplierBp = tier?.earnMultiplierBp ?? BASE_MULTIPLIER_BP;
  const tieredPoints = applyBp(ratePoints, tierMultiplierBp);
  const multiplier = Math.max(invoiceMultiplierBp ?? BASE_MULTIPLIER_BP, BASE_MULTIPLIER_BP);
  const multiplied = applyBp(tieredPoints, multiplier);
  return {
    ratePoints,
    tierMultiplierBp,
    tieredPoints,
    invoiceMultiplierBp: multiplier,
    visitPoints: program.visitPoints,
    total: multiplied + program.visitPoints,
  };
}

/**
 * Extra points when a larger multiplier for an invoice arrives after its points were earned (events
 * arrive in any order). Multipliers do not stack: the largest one counts.
 */
export function multiplierBonus(tieredPoints: number, appliedBp: number, newBp: number): number {
  if (newBp <= appliedBp) return 0;
  return applyBp(tieredPoints, newBp) - applyBp(tieredPoints, appliedBp);
}

/** Parses a `pointsMultiplierBasisPoints` string from `RewardGranted`; `null` when unusable. */
export function parseMultiplierBp(raw: string | null): number | null {
  if (raw === null || !/^\d{1,6}$/.test(raw)) return null;
  const value = Number(raw);
  return value > BASE_MULTIPLIER_BP && value <= 10 * BASE_MULTIPLIER_BP ? value : null;
}
