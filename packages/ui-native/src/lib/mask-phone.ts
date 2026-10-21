import { Phone, type CountryCode } from '@pravah/kernel';

/**
 * Masks a phone number for display ("+91 98XXX XX210"). Valid numbers go through the kernel
 * `Phone` value object; anything else keeps only the last three digits so a typo never leaks a
 * full number into a screen or log.
 */
export function maskPhone(raw: string, country: CountryCode = 'IN'): string {
  const parsed = Phone.create(raw, country);
  if (parsed.ok) return parsed.value.masked();
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 0) return '';
  if (digits.length <= 3) return 'X'.repeat(digits.length);
  return `${'X'.repeat(digits.length - 3)}${digits.slice(-3)}`;
}
