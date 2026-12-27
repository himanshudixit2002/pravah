import {
  EmailSchema,
  OtpTokenSchema,
  PasswordSchema,
  PhoneSchema,
  TotpCodeSchema,
} from '@pravah/identity-access';
import { AcceptInviteInputSchema } from '@pravah/organizations';
import { Phone } from '@pravah/kernel';
import { z } from 'zod';

/**
 * Form schemas of the auth surface. Each rule comes from the identity-access contracts (the same
 * schemas its use cases re-validate with); only the messages are ours: stable keys of the
 * `auth.validation` catalog, which `AuthFormMessage` translates on the client.
 */

const satisfies =
  (schema: z.ZodType) =>
  (value: string): boolean =>
    schema.safeParse(value).success;

export const EmailFieldSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'EMAIL_REQUIRED')
  .refine(satisfies(EmailSchema), 'EMAIL_INVALID');

/** `PhoneInput` emits E.164; India-specific number rules come from the kernel `Phone`. */
export const PhoneFieldSchema = z
  .string()
  .trim()
  .min(1, 'PHONE_REQUIRED')
  .refine((value) => satisfies(PhoneSchema)(value) && Phone.isValid(value), 'PHONE_INVALID');

/** New passwords follow the contract (8 to 72 characters: Supabase minimum, bcrypt maximum). */
export const NewPasswordFieldSchema = z
  .string()
  .min(1, 'PASSWORD_REQUIRED')
  .refine(satisfies(PasswordSchema), 'PASSWORD_RULES');

export const OtpCodeFieldSchema = z
  .string()
  .regex(/^\d{6}$/, 'CODE_INVALID')
  .refine(satisfies(OtpTokenSchema), 'CODE_INVALID');

export const TotpFieldSchema = z.string().refine(satisfies(TotpCodeSchema), 'CODE_INVALID');

/** Re-checked with `safeNext` before use: only same-origin, non-auth destinations survive. */
export const NextFieldSchema = z.string().max(2048).nullable();

export const DisplayNameFieldSchema = z
  .string()
  .trim()
  .min(1, 'NAME_REQUIRED')
  .max(80, 'NAME_TOO_LONG');

const consentFields = {
  marketingConsent: z.boolean(),
  acceptTerms: z.boolean().refine((accepted) => accepted, 'TERMS_REQUIRED'),
};

export const PasswordSignInSchema = z.object({
  email: EmailFieldSchema,
  password: NewPasswordFieldSchema,
  rememberDevice: z.boolean(),
  next: NextFieldSchema,
});
export type PasswordSignInValues = z.input<typeof PasswordSignInSchema>;

export const MagicLinkSignInSchema = z.object({ email: EmailFieldSchema, next: NextFieldSchema });
export type MagicLinkSignInValues = z.input<typeof MagicLinkSignInSchema>;

export const PhoneOtpSignInSchema = z.object({ phone: PhoneFieldSchema, next: NextFieldSchema });
export type PhoneOtpSignInValues = z.input<typeof PhoneOtpSignInSchema>;

export const PasswordSignUpSchema = z.object({
  displayName: DisplayNameFieldSchema,
  email: EmailFieldSchema,
  password: NewPasswordFieldSchema,
  ...consentFields,
  next: NextFieldSchema,
});
export type PasswordSignUpValues = z.input<typeof PasswordSignUpSchema>;

export const MagicLinkSignUpSchema = z.object({
  email: EmailFieldSchema,
  ...consentFields,
  next: NextFieldSchema,
});
export type MagicLinkSignUpValues = z.input<typeof MagicLinkSignUpSchema>;

export const PhoneOtpSignUpSchema = z.object({
  phone: PhoneFieldSchema,
  ...consentFields,
  next: NextFieldSchema,
});
export type PhoneOtpSignUpValues = z.input<typeof PhoneOtpSignUpSchema>;

export const GoogleSignInSchema = z.object({ next: NextFieldSchema });

export const VerifyCodeSchema = z.object({ code: OtpCodeFieldSchema });
export type VerifyCodeValues = z.input<typeof VerifyCodeSchema>;

export const ForgotPasswordSchema = z.object({ email: EmailFieldSchema });
export type ForgotPasswordValues = z.input<typeof ForgotPasswordSchema>;

export const ResetPasswordSchema = z
  .object({ password: NewPasswordFieldSchema, confirmPassword: z.string() })
  .refine((values) => values.password === values.confirmPassword, {
    message: 'PASSWORDS_DIFFERENT',
    path: ['confirmPassword'],
  });
export type ResetPasswordValues = z.input<typeof ResetPasswordSchema>;

export const TwoFactorSchema = z.object({ code: TotpFieldSchema, next: NextFieldSchema });
export type TwoFactorValues = z.input<typeof TwoFactorSchema>;

export const ConfirmTotpEnrollmentSchema = z.object({
  factorId: z.string().min(1).max(128),
  code: TotpFieldSchema,
});
export type ConfirmTotpEnrollmentValues = z.input<typeof ConfirmTotpEnrollmentSchema>;

/** The invite token comes from the URL; its format rule is the organizations contract's. */
export const AcceptInviteSchema = AcceptInviteInputSchema;
