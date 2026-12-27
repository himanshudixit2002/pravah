import {
  DISPLAY_NAME_MAX_LENGTH,
  LOCALES,
  PasswordSchema,
  THEMES,
  isValidTimezone,
} from '@pravah/identity-access';
import { Email, Phone } from '@pravah/kernel';
import { z } from 'zod';

/**
 * Form schemas of the account settings. Every rule comes from the identity-access and customers
 * contracts (the same rules their use cases re-validate with); only the messages are ours: stable
 * keys of `customer.validation` or the shared `FIELD_*` keys of `errors`.
 */

export const ProfileFormSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, 'FIELD_REQUIRED')
    .max(DISPLAY_NAME_MAX_LENGTH, 'FIELD_TOO_LONG'),
  avatarFileId: z.uuid().nullable(),
  marketingConsent: z.boolean(),
});
export type ProfileFormValues = z.input<typeof ProfileFormSchema>;
export type ProfileFormOutput = z.output<typeof ProfileFormSchema>;

export const PreferencesFormSchema = z.object({
  locale: z.enum(LOCALES),
  timezone: z.string().refine((zone) => isValidTimezone(zone), 'TIMEZONE_INVALID'),
  theme: z.enum(THEMES),
  reducedMotion: z.boolean(),
});
export type PreferencesFormValues = z.input<typeof PreferencesFormSchema>;

export const ChangePasswordFormSchema = z
  .object({
    password: z
      .string()
      .min(1, 'FIELD_REQUIRED')
      .refine((value) => PasswordSchema.safeParse(value).success, 'PASSWORD_RULES'),
    confirmPassword: z.string().min(1, 'FIELD_REQUIRED'),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: 'PASSWORDS_DIFFERENT',
    path: ['confirmPassword'],
  });
export type ChangePasswordFormValues = z.input<typeof ChangePasswordFormSchema>;

/** A phone number (Indian numbers may skip +91) or an email address, as a business recorded it. */
export function isPlausibleContact(raw: string): boolean {
  const value = raw.trim();
  return value.includes('@') ? Email.isValid(value) : Phone.isValid(value);
}

export const LinkContactFormSchema = z.object({
  contact: z
    .string()
    .trim()
    .min(1, 'CONTACT_REQUIRED')
    .max(254, 'FIELD_TOO_LONG')
    .refine(isPlausibleContact, 'CONTACT_INVALID'),
});
export type LinkContactFormValues = z.input<typeof LinkContactFormSchema>;

export const LinkCodeFormSchema = z.object({
  otp: z.string().regex(/^\d{6}$/, 'CODE_INVALID'),
});
export type LinkCodeFormValues = z.input<typeof LinkCodeFormSchema>;
