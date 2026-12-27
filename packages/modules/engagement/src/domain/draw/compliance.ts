import { ok, type DomainError, type Result } from '@pravah/kernel';
import { integerIn, invalid } from '../validation';

/**
 * Prize promotions are regulated (SPEC: Compliance): every draw carries its terms, who may take part,
 * the jurisdiction whose rules apply, and whether the no-purchase-necessary route is open.
 */
export interface DrawCompliance {
  readonly terms: string;
  /** ISO 3166-1 alpha-2 country whose promotion rules apply. */
  readonly jurisdiction: string;
  /** State or region codes allowed to enter; empty means the whole jurisdiction. */
  readonly eligibleRegions: readonly string[];
  readonly minimumAge: number | null;
  /** The free entry form creates entries with source `free_entry`. */
  readonly freeEntryEnabled: boolean;
}

export const TERMS_MAX = 10_000;
export const MAX_REGIONS = 40;

export const DEFAULT_COMPLIANCE: DrawCompliance = {
  terms: '',
  jurisdiction: 'IN',
  eligibleRegions: [],
  minimumAge: 18,
  freeEntryEnabled: false,
};

export function validateCompliance(c: DrawCompliance): Result<DrawCompliance, DomainError> {
  if (c.terms.length > TERMS_MAX)
    return invalid('compliance.terms', `at most ${TERMS_MAX} characters`);
  if (!/^[A-Z]{2}$/.test(c.jurisdiction)) {
    return invalid('compliance.jurisdiction', 'a two-letter country code');
  }
  if (c.eligibleRegions.length > MAX_REGIONS) {
    return invalid('compliance.eligibleRegions', `at most ${MAX_REGIONS} regions`);
  }
  if (c.eligibleRegions.some((r) => !/^[A-Z0-9]{2,3}$/.test(r))) {
    return invalid('compliance.eligibleRegions', 'two- or three-character region codes');
  }
  if (c.minimumAge !== null) {
    const age = integerIn('compliance.minimumAge', c.minimumAge, 0, 100);
    if (!age.ok) return age;
  }
  return ok({ ...c, terms: c.terms.trim(), eligibleRegions: [...new Set(c.eligibleRegions)] });
}

/** A self-declared participant profile checked against the rules (free entry form). */
export interface EntrantDeclaration {
  readonly regionCode?: string | null | undefined;
  readonly ageConfirmed: boolean;
}

/** `null` when the entrant may enter, otherwise the reason. */
export function eligibilityProblem(c: DrawCompliance, d: EntrantDeclaration): string | null {
  if (c.minimumAge !== null && c.minimumAge > 0 && !d.ageConfirmed) return 'age';
  if (c.eligibleRegions.length > 0) {
    const region = d.regionCode?.toUpperCase() ?? null;
    if (region === null || !c.eligibleRegions.includes(region)) return 'region';
  }
  return null;
}
