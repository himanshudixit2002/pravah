import {
  type DomainError,
  type RandomnessSource,
  type Result,
  type UserId,
  err,
  ok,
} from '@pravah/kernel';
import { maskContact, type Contact } from './contact';
import { CustomerErrors } from './errors';
import { type LinkVerificationId } from './types';

export const OTP_LENGTH = 6;
export const OTP_TTL_SECONDS = 10 * 60;
export const MAX_OTP_ATTEMPTS = 5;
/** Verification starts a user may make per rolling hour. */
export const LINK_STARTS_PER_HOUR = 3;
export const LINK_RATE_WINDOW_MS = 60 * 60 * 1000;

/** The full row; `otpHash` is never readable by clients (column privileges) and never returned by adapters. */
export interface LinkVerificationProps {
  readonly id: LinkVerificationId;
  readonly userId: UserId;
  readonly contact: Contact;
  readonly contactMasked: string;
  readonly otpHash: string;
  readonly expiresAt: Date;
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly verifiedAt: Date | null;
  readonly createdAt: Date;
}

/** What a client may see about a verification. */
export type LinkVerificationView = Omit<LinkVerificationProps, 'otpHash' | 'contact'> & {
  readonly contactType: Contact['type'];
};

export function toLinkVerificationView(v: LinkVerificationProps): LinkVerificationView {
  return {
    id: v.id,
    userId: v.userId,
    contactType: v.contact.type,
    contactMasked: v.contactMasked,
    expiresAt: v.expiresAt,
    attempts: v.attempts,
    maxAttempts: v.maxAttempts,
    verifiedAt: v.verifiedAt,
    createdAt: v.createdAt,
  };
}

/** Six decimal digits from the randomness port (leading zeros allowed). */
export function generateOtp(random: RandomnessSource): string {
  let otp = '';
  for (let i = 0; i < OTP_LENGTH; i += 1) otp += String(random.int(10));
  return otp;
}

/**
 * The string whose SHA-256 hex digest is stored: the verification id salts the code so equal codes never
 * share a hash. `customers_confirm_link` computes `encode(digest(id || ':' || otp, 'sha256'), 'hex')`.
 */
export function otpHashInput(id: LinkVerificationId, otp: string): string {
  return `${id}:${otp}`;
}

export interface CreateLinkVerificationInput {
  readonly id: LinkVerificationId;
  readonly userId: UserId;
  readonly contact: Contact;
  readonly otpHash: string;
  readonly now: Date;
  readonly ttlSeconds?: number | undefined;
  readonly maxAttempts?: number | undefined;
}

export function createLinkVerification(input: CreateLinkVerificationInput): LinkVerificationProps {
  return {
    id: input.id,
    userId: input.userId,
    contact: input.contact,
    contactMasked: maskContact(input.contact),
    otpHash: input.otpHash,
    expiresAt: new Date(input.now.getTime() + (input.ttlSeconds ?? OTP_TTL_SECONDS) * 1000),
    attempts: 0,
    maxAttempts: input.maxAttempts ?? MAX_OTP_ATTEMPTS,
    verifiedAt: null,
    createdAt: input.now,
  };
}

/**
 * What the store keeps: expiry and attempts capped at the platform maximums whatever the caller asked,
 * as `customers_start_link` does in SQL.
 */
export function capVerification(
  verification: LinkVerificationProps,
  now: Date,
): LinkVerificationProps {
  const latest = now.getTime() + OTP_TTL_SECONDS * 1000;
  return {
    ...verification,
    expiresAt:
      verification.expiresAt.getTime() > latest ? new Date(latest) : verification.expiresAt,
    maxAttempts: Math.min(Math.max(verification.maxAttempts, 1), MAX_OTP_ATTEMPTS),
  };
}

export type OtpCheck =
  | { readonly outcome: 'verified'; readonly verification: LinkVerificationProps }
  | {
      readonly outcome: 'rejected';
      readonly verification: LinkVerificationProps;
      readonly error: DomainError;
    };

/**
 * Pure check of a candidate hash. A wrong code consumes an attempt (the caller persists the returned
 * row even on rejection, which is why the SQL function reports rejections as values, not exceptions).
 */
export function checkOtp(
  verification: LinkVerificationProps,
  candidateHash: string,
  now: Date,
): Result<OtpCheck> {
  if (verification.verifiedAt !== null) {
    return err(CustomerErrors.LinkAlreadyVerified({ verificationId: verification.id }));
  }
  if (now.getTime() >= verification.expiresAt.getTime()) {
    return err(CustomerErrors.LinkOtpExpired({ verificationId: verification.id }));
  }
  if (verification.attempts >= verification.maxAttempts) {
    return err(CustomerErrors.LinkOtpMaxAttempts({ verificationId: verification.id }));
  }
  if (candidateHash === verification.otpHash) {
    return ok({ outcome: 'verified', verification: { ...verification, verifiedAt: now } });
  }
  const attempts = verification.attempts + 1;
  const remaining = verification.maxAttempts - attempts;
  return ok({
    outcome: 'rejected',
    verification: { ...verification, attempts },
    error:
      remaining <= 0
        ? CustomerErrors.LinkOtpMaxAttempts({
            verificationId: verification.id,
            attemptsRemaining: 0,
          })
        : CustomerErrors.LinkOtpInvalid({
            verificationId: verification.id,
            attemptsRemaining: remaining,
          }),
  });
}

/** True when the user started at least `limit` verifications inside the window ending at `now`. */
export function isRateLimited(
  startedAt: readonly Date[],
  now: Date,
  limit: number = LINK_STARTS_PER_HOUR,
  windowMs: number = LINK_RATE_WINDOW_MS,
): boolean {
  const since = now.getTime() - windowMs;
  return startedAt.filter((d) => d.getTime() > since).length >= limit;
}
