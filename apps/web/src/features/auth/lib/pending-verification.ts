import { Email, Phone } from '@pravah/kernel';
import { z } from 'zod';

/**
 * Who is waiting for a one-time code, kept in a short-lived httpOnly cookie between "send code"
 * and `/verify`, so the phone number or email never travels in a URL (history, logs, referrers).
 * Tampering gains nothing: the code is still checked by Supabase, `next` is re-validated on use,
 * and Supabase rate-limits sends on its own.
 */
export const PENDING_VERIFICATION_COOKIE = 'pravah-auth-pending';
export const PENDING_VERIFICATION_MAX_AGE_SECONDS = 15 * 60;

export const PendingVerificationSchema = z.object({
  /** `sms`: phone OTP. `email`: magic link or email code (and sign-up confirmation). */
  channel: z.enum(['sms', 'email']),
  /** E.164 phone or normalised email. */
  target: z.string().min(3).max(254),
  purpose: z.enum(['sign-in', 'sign-up']),
  /** A password sign-up waiting for its e-mail confirmation (rather than a sign-in code). */
  confirmation: z.boolean(),
  /** When the last code went out (epoch ms), for the resend cooldown. */
  sentAt: z.number().int().nonnegative(),
  next: z.string().max(2048).nullable(),
  /** Sign-up details applied once the code is verified on `/verify`. */
  displayName: z.string().max(80).nullable(),
  marketingConsent: z.boolean(),
});
export type PendingVerification = z.infer<typeof PendingVerificationSchema>;

function toBase64Url(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): string | null {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) return null;
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  try {
    const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
    return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
  } catch {
    return null;
  }
}

/** Cookie-safe text (base64url JSON: names may be in Devanagari). */
export function encodePendingVerification(value: PendingVerification): string {
  return toBase64Url(JSON.stringify(PendingVerificationSchema.parse(value)));
}

/** The pending verification, or null for a missing, malformed or tampered-with cookie. */
export function decodePendingVerification(raw: string | undefined): PendingVerification | null {
  if (!raw) return null;
  const json = fromBase64Url(raw);
  if (json === null) return null;
  try {
    const parsed = PendingVerificationSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** "+91 98XXX XX210" or "ra•••@gmail.com": enough to recognise, not enough to harvest. */
export function maskTarget(pending: Pick<PendingVerification, 'channel' | 'target'>): string {
  if (pending.channel === 'sms') {
    const phone = Phone.create(pending.target);
    return phone.ok ? phone.value.masked() : pending.target.replace(/\d(?=\d{3})/g, 'X');
  }
  const email = Email.create(pending.target);
  return email.ok ? email.value.masked() : '•••';
}
