import { unbiasedInt, type RandomnessSource } from '@pravah/kernel';
import { type DeliveryOtpState } from './fulfilment';
import { ORDER_LIMITS } from './types';

/** A six-digit code, uniform over 000000-999999, from the injected randomness source. */
export function generateDeliveryOtp(random: RandomnessSource): string {
  const value = unbiasedInt((n) => random.bytes(n), 10 ** ORDER_LIMITS.otpLength);
  return String(value).padStart(ORDER_LIMITS.otpLength, '0');
}

export function isOtpShaped(code: string): boolean {
  return new RegExp(`^[0-9]{${ORDER_LIMITS.otpLength}}$`).test(code);
}

/**
 * What gets hashed: the order id binds a code to one order, so a code leaked for one parcel never
 * proves another. `orders_capture_proof` compares the stored hash with the candidate's.
 */
export function otpHashInput(orderId: string, code: string): string {
  return `order-delivery:${orderId}:${code}`;
}

export type OtpVerdict = 'verified' | 'invalid' | 'expired' | 'locked';

/** The stored OTP as the repositories see it (the hash plus its non-secret state). */
export interface StoredOtp extends DeliveryOtpState {
  readonly hash: string;
}

/**
 * The verification rule both adapters apply: locked after `maxAttempts` wrong tries, expired after
 * `expiresAt`, else the hashes must match. A wrong try counts even when the next one is right.
 */
export function judgeOtp(stored: StoredOtp, candidateHash: string, now: Date): OtpVerdict {
  if (stored.attempts >= stored.maxAttempts) return 'locked';
  if (now.getTime() > stored.expiresAt.getTime()) return 'expired';
  return stored.hash === candidateHash ? 'verified' : 'invalid';
}

export function otpExpiry(now: Date, ttlMinutes: number): Date {
  return new Date(now.getTime() + ttlMinutes * 60_000);
}
