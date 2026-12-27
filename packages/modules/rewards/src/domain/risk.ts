import { describe, type Description } from './rules/types';
import { REVIEW_THRESHOLD, type ClaimMethod } from './types';

/** One explainable contribution to a claim's risk score. */
export interface RiskFactor {
  readonly key: string;
  readonly points: number;
  readonly detail: Description;
}

export interface RiskAssessment {
  /** 0-100. */
  readonly score: number;
  readonly factors: readonly RiskFactor[];
  readonly requiresReview: boolean;
}

export interface BlocklistHit {
  readonly kind: string;
  readonly value: string;
}

/** What the scorer knows about a claim. Pure inputs: counts come from `VelocityCounter`. */
export interface RiskInput {
  readonly method: ClaimMethod;
  /** QR signature verified, invoice matched, or an imported sale matched. */
  readonly verified: boolean;
  readonly customerClaimsLastHour: number;
  readonly customerClaimsLastDay: number;
  readonly deviceClaimsLastDay: number | null;
  readonly ipClaimsLastDay: number | null;
  readonly blocklistHits: readonly BlocklistHit[];
  /** The same purchase was claimed before by someone else (any status). */
  readonly fingerprintSeenElsewhere: boolean;
  /** Days between the purchase and the claim; null when unknown. */
  readonly invoiceAgeDays: number | null;
  readonly amountMinor: bigint | null;
  readonly deviceKnown: boolean;
}

export interface RiskThresholds {
  readonly customerPerHour: number;
  readonly customerPerDay: number;
  readonly devicePerDay: number;
  readonly ipPerDay: number;
  readonly staleDays: number;
  readonly veryStaleDays: number;
  readonly highAmountMinor: bigint;
}

export const DEFAULT_RISK_THRESHOLDS: RiskThresholds = {
  customerPerHour: 3,
  customerPerDay: 5,
  devicePerDay: 5,
  ipPerDay: 10,
  staleDays: 30,
  veryStaleDays: 90,
  highAmountMinor: 5_000_000n,
};

/** Points per factor. Anything blocklisted alone crosses the review threshold. */
export const RISK_WEIGHTS = {
  blocklisted: 100,
  futureInvoice: 60,
  duplicateFingerprint: 40,
  customerVelocityHour: 30,
  unverifiedProof: 25,
  deviceVelocity: 25,
  customerVelocityDay: 20,
  ipVelocity: 20,
  veryStaleInvoice: 30,
  staleInvoice: 15,
  highAmount: 10,
  unknownDevice: 5,
} as const;

/**
 * Scores a claim from explainable factors (capped at 100); `requiresReview` routes it to the manual
 * review queue at 60 or above. Deterministic: the same input always yields the same score and factors.
 */
export function scoreClaim(input: RiskInput, t: RiskThresholds = DEFAULT_RISK_THRESHOLDS): RiskAssessment {
  const factors: RiskFactor[] = [];
  const add = (key: string, points: number, text: string, params: Record<string, string | number> = {}) =>
    factors.push({ key, points, detail: describe(`risk.${key}`, text, params) });
  if (input.blocklistHits.length > 0) {
    add('blocklisted', RISK_WEIGHTS.blocklisted, 'The customer, device or network is blocklisted', {
      kinds: input.blocklistHits.map((h) => h.kind).join(','),
    });
  }
  if (input.invoiceAgeDays !== null && input.invoiceAgeDays < 0) {
    add('future_invoice', RISK_WEIGHTS.futureInvoice, 'The invoice date is in the future');
  }
  if (input.fingerprintSeenElsewhere) {
    add('duplicate_fingerprint', RISK_WEIGHTS.duplicateFingerprint, 'Someone else already claimed this purchase');
  }
  if (input.customerClaimsLastHour > t.customerPerHour) {
    add('customer_velocity_hour', RISK_WEIGHTS.customerVelocityHour, 'Many claims from this customer in the last hour', {
      count: input.customerClaimsLastHour,
    });
  }
  if (input.customerClaimsLastDay > t.customerPerDay) {
    add('customer_velocity_day', RISK_WEIGHTS.customerVelocityDay, 'Many claims from this customer today', {
      count: input.customerClaimsLastDay,
    });
  }
  if (input.deviceClaimsLastDay !== null && input.deviceClaimsLastDay > t.devicePerDay) {
    add('device_velocity', RISK_WEIGHTS.deviceVelocity, 'Many claims from this device today', {
      count: input.deviceClaimsLastDay,
    });
  }
  if (input.ipClaimsLastDay !== null && input.ipClaimsLastDay > t.ipPerDay) {
    add('ip_velocity', RISK_WEIGHTS.ipVelocity, 'Many claims from this network today', {
      count: input.ipClaimsLastDay,
    });
  }
  if (!input.verified && input.method === 'external_upload') {
    add('unverified_proof', RISK_WEIGHTS.unverifiedProof, 'The uploaded invoice is not matched to any sale');
  }
  if (input.invoiceAgeDays !== null && input.invoiceAgeDays > t.veryStaleDays) {
    add('very_stale_invoice', RISK_WEIGHTS.veryStaleInvoice, 'The purchase is more than three months old', {
      days: input.invoiceAgeDays,
    });
  } else if (input.invoiceAgeDays !== null && input.invoiceAgeDays > t.staleDays) {
    add('stale_invoice', RISK_WEIGHTS.staleInvoice, 'The purchase is more than a month old', {
      days: input.invoiceAgeDays,
    });
  }
  if (input.amountMinor !== null && input.amountMinor >= t.highAmountMinor) {
    add('high_amount', RISK_WEIGHTS.highAmount, 'An unusually large bill');
  }
  if (!input.deviceKnown) add('unknown_device', RISK_WEIGHTS.unknownDevice, 'No device identifier was sent');
  const score = Math.min(100, factors.reduce((acc, f) => acc + f.points, 0));
  return { score, factors, requiresReview: score >= REVIEW_THRESHOLD };
}
