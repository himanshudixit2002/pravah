import { Phone, type CountryCode } from '@pravah/kernel';

export const INDIA_NATIONAL_LENGTH = 10;

/** Keeps digits only and caps the length (national number, no dial code). */
export function sanitizePhoneDigits(
  raw: string,
  maxLength: number = INDIA_NATIONAL_LENGTH,
): string {
  return raw.replace(/\D/g, '').slice(0, maxLength);
}

/** "98765 43210" style grouping for a partial or complete Indian national number. */
export function formatNationalDigits(digits: string): string {
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)} ${digits.slice(5)}`;
}

/** Validates through the kernel `Phone` value object; null while the number is incomplete or invalid. */
export function phoneFromDigits(digits: string, country: CountryCode = 'IN'): Phone | null {
  if (digits.length === 0) return null;
  const result = Phone.create(digits, country);
  return result.ok ? result.value : null;
}
