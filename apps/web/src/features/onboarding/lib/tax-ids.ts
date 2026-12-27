import { GstinSchema, PanSchema } from '@pravah/organizations';
import { isIndianStateCode } from '@pravah/tax';

/**
 * GSTIN and PAN format rules for the onboarding form. The patterns are the organizations
 * contract's; verification against government records is a designed-later adapter
 * (the later-gstin-verification item, tagged in the organizations module), so only the format is
 * checked.
 */

export function normalizeTaxId(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

export function isGstin(value: string): boolean {
  const gstin = normalizeTaxId(value);
  return GstinSchema.safeParse(gstin).success && isIndianStateCode(gstin.slice(0, 2));
}

export function isPan(value: string): boolean {
  return PanSchema.safeParse(normalizeTaxId(value)).success;
}

/** The registration state: a GSTIN starts with the GST state code. */
export function stateCodeOfGstin(value: string): string | null {
  const gstin = normalizeTaxId(value);
  return isGstin(gstin) ? gstin.slice(0, 2) : null;
}

/** Characters 3 to 12 of a GSTIN are the holder's PAN. */
export function panOfGstin(value: string): string | null {
  const gstin = normalizeTaxId(value);
  return isGstin(gstin) ? gstin.slice(2, 12) : null;
}
