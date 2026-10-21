import { type UserId } from '@pravah/kernel';

/**
 * Provider-neutral view of an authenticated user. Supabase Auth (ADR-0013) is the only
 * implementation today, but nothing outside `infrastructure/` knows its shapes.
 */
export interface AuthUser {
  readonly id: UserId;
  readonly email: string | null;
  readonly phone: string | null;
  readonly emailVerifiedAt: Date | null;
  readonly phoneVerifiedAt: Date | null;
  readonly createdAt: Date | null;
  /** True when at least one verified second factor exists. */
  readonly mfaEnrolled: boolean;
}

export interface AuthSession {
  /** The provider's session identifier (Supabase: the `session_id` JWT claim). */
  readonly sessionId: string;
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresAt: Date | null;
  readonly user: AuthUser;
}

export type MfaFactorType = 'totp' | 'phone' | 'webauthn';

export interface MfaFactor {
  readonly id: string;
  readonly type: MfaFactorType;
  readonly friendlyName: string | null;
  readonly status: 'verified' | 'unverified';
  readonly createdAt: Date | null;
}

/** Secrets returned by TOTP enrolment: show once, never log, never persist. */
export interface TotpEnrollment {
  readonly factorId: string;
  readonly qrCodeSvg: string;
  readonly secret: string;
  readonly uri: string;
}

export type OtpType = 'sms' | 'email' | 'magiclink';

/** `local` signs out this device, `others` every other device, `global` all of them. */
export type SignOutScope = 'local' | 'others' | 'global';

export type OtpChannel = 'sms' | 'whatsapp';
