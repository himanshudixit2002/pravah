import { type RandomnessSource } from '@pravah/kernel';

/** Human-friendly alphabet without 0, O, 1 or I (same as rewards' voucher codes). */
export const REFERRAL_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const REFERRAL_CODE_LENGTH = 8;
export const REFERRAL_CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;

/** A random code, each character drawn uniformly (rejection sampling in the port). */
export function generateReferralCode(random: RandomnessSource): string {
  let code = '';
  for (let i = 0; i < REFERRAL_CODE_LENGTH; i++) {
    code += REFERRAL_CODE_ALPHABET[random.int(REFERRAL_CODE_ALPHABET.length)] ?? 'A';
  }
  return code;
}

/** Codes are typed by people: trim, upper-case, drop spaces and dashes. `null` if not a valid code. */
export function normalizeReferralCode(raw: string): string | null {
  const code = raw.trim().toUpperCase().replace(/[\s-]/g, '');
  return REFERRAL_CODE_PATTERN.test(code) ? code : null;
}

/** The share link for a code: `<base>/r/<code>`. */
export function referralLink(baseUrl: string, code: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/r/${code}`;
}
