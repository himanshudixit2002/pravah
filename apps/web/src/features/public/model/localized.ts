import { type LocalizedName } from './types';

/** Picks the visitor's language from data that carries its own translations. */
export function localized(name: LocalizedName, locale: string): string {
  return locale.toLowerCase().startsWith('hi') ? name.hi || name.en : name.en || name.hi;
}

/**
 * Distance for a business card: metres below one kilometre, one decimal below ten, whole
 * kilometres beyond. Returns the unit so the catalog chooses the wording.
 */
export function distanceParts(km: number): { readonly unit: 'm' | 'km'; readonly value: number } {
  if (km < 1) return { unit: 'm', value: Math.max(50, Math.round((km * 1000) / 50) * 50) };
  if (km < 10) return { unit: 'km', value: Math.round(km * 10) / 10 };
  return { unit: 'km', value: Math.round(km) };
}
