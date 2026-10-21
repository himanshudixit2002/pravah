import { z } from 'zod';
import {
  CaptchaTokenSchema,
  EmailSchema,
  IsoDateTimeSchema,
  OtpTokenSchema,
  PasswordSchema,
  PhoneSchema,
  TotpCodeSchema,
  UuidSchema,
} from './common';

const PasswordCredentialsSchema = z.union([
  z.object({ email: EmailSchema, password: PasswordSchema }),
  z.object({ phone: PhoneSchema, password: PasswordSchema }),
]);

export const SignInWithPasswordInputSchema = z.object({
  credentials: PasswordCredentialsSchema,
  captchaToken: CaptchaTokenSchema.optional(),
});
export type SignInWithPasswordInput = z.infer<typeof SignInWithPasswordInputSchema>;

export const SignUpWithPasswordInputSchema = z.object({
  credentials: PasswordCredentialsSchema,
  displayName: z.string().trim().min(1).max(80).optional(),
  emailRedirectTo: z.url().optional(),
  captchaToken: CaptchaTokenSchema.optional(),
});
export type SignUpWithPasswordInput = z.infer<typeof SignUpWithPasswordInputSchema>;

export const MagicLinkInputSchema = z.object({
  email: EmailSchema,
  redirectTo: z.url().optional(),
  captchaToken: CaptchaTokenSchema.optional(),
});
export type MagicLinkInput = z.infer<typeof MagicLinkInputSchema>;

export const PhoneOtpInputSchema = z.object({
  phone: PhoneSchema,
  channel: z.enum(['sms', 'whatsapp']).optional(),
  captchaToken: CaptchaTokenSchema.optional(),
});
export type PhoneOtpInput = z.infer<typeof PhoneOtpInputSchema>;

export const VerifyOtpInputSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('sms'), phone: PhoneSchema, token: OtpTokenSchema }),
  z.object({ type: z.literal('email'), email: EmailSchema, token: OtpTokenSchema }),
  z.object({ type: z.literal('magiclink'), email: EmailSchema, token: OtpTokenSchema }),
]);
export type VerifyOtpInput = z.infer<typeof VerifyOtpInputSchema>;

export const GoogleSignInInputSchema = z.object({ redirectTo: z.url() });
export type GoogleSignInInput = z.infer<typeof GoogleSignInInputSchema>;

export const SignOutInputSchema = z.object({
  scope: z.enum(['local', 'others', 'global']).default('local'),
  /** Lets the registry mark this device's row revoked too. */
  supabaseSessionId: z.string().min(1).max(128).nullable().default(null),
});
export type SignOutInput = z.input<typeof SignOutInputSchema>;

export const RefreshSessionInputSchema = z.object({
  refreshToken: z.string().min(1).optional(),
});
export type RefreshSessionInput = z.infer<typeof RefreshSessionInputSchema>;

export const EnrollTotpInputSchema = z.object({
  friendlyName: z.string().trim().min(1).max(60).optional(),
});
export type EnrollTotpInput = z.infer<typeof EnrollTotpInputSchema>;

export const VerifyTotpInputSchema = z.object({
  factorId: z.string().min(1).max(128),
  code: TotpCodeSchema,
});
export type VerifyTotpInput = z.infer<typeof VerifyTotpInputSchema>;

export const UnenrollFactorInputSchema = z.object({ factorId: z.string().min(1).max(128) });
export type UnenrollFactorInput = z.infer<typeof UnenrollFactorInputSchema>;

export const AuthUserDtoSchema = z.object({
  id: UuidSchema,
  email: z.string().nullable(),
  phone: z.string().nullable(),
  emailVerifiedAt: IsoDateTimeSchema.nullable(),
  phoneVerifiedAt: IsoDateTimeSchema.nullable(),
  mfaEnrolled: z.boolean(),
});
export type AuthUserDto = z.infer<typeof AuthUserDtoSchema>;

/** Returned to the calling process only; apps persist it through their `SessionStorageAdapter`. */
export const AuthSessionDtoSchema = z.object({
  sessionId: z.string(),
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresAt: IsoDateTimeSchema.nullable(),
  user: AuthUserDtoSchema,
});
export type AuthSessionDto = z.infer<typeof AuthSessionDtoSchema>;

export const SignUpOutcomeDtoSchema = z.object({
  user: AuthUserDtoSchema,
  session: AuthSessionDtoSchema.nullable(),
  /** True when the provider wants the email confirmed before the first session. */
  confirmationRequired: z.boolean(),
});
export type SignUpOutcomeDto = z.infer<typeof SignUpOutcomeDtoSchema>;

export const MfaFactorDtoSchema = z.object({
  id: z.string(),
  type: z.enum(['totp', 'phone', 'webauthn']),
  friendlyName: z.string().nullable(),
  status: z.enum(['verified', 'unverified']),
  createdAt: IsoDateTimeSchema.nullable(),
});
export type MfaFactorDto = z.infer<typeof MfaFactorDtoSchema>;

export const TotpEnrollmentDtoSchema = z.object({
  factorId: z.string(),
  qrCodeSvg: z.string(),
  secret: z.string(),
  uri: z.string(),
});
export type TotpEnrollmentDto = z.infer<typeof TotpEnrollmentDtoSchema>;

export const OAuthStartDtoSchema = z.object({ url: z.url() });
export type OAuthStartDto = z.infer<typeof OAuthStartDtoSchema>;
