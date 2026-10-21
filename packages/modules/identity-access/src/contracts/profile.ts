import { z } from 'zod';
import {
  EmailSchema,
  IsoDateTimeSchema,
  LocaleSchema,
  PhoneSchema,
  SignInMethodSchema,
  ThemeSchema,
  UuidSchema,
} from './common';

/** Shape of `user_profiles.locale/timezone/theme` plus the `preferences` jsonb. */
export const PreferencesDtoSchema = z.object({
  locale: LocaleSchema,
  timezone: z.string().min(1).max(64),
  theme: ThemeSchema,
  reducedMotion: z.boolean(),
});
export type PreferencesDto = z.infer<typeof PreferencesDtoSchema>;

export const UpdatePreferencesInputSchema = PreferencesDtoSchema.partial();
export type UpdatePreferencesInput = z.infer<typeof UpdatePreferencesInputSchema>;

export const ConsentLogEntryDtoSchema = z.object({
  key: z.enum(['marketing', 'account_deletion']),
  granted: z.boolean(),
  at: IsoDateTimeSchema,
  source: z.string(),
});
export type ConsentLogEntryDto = z.infer<typeof ConsentLogEntryDtoSchema>;

export const ProfileStatusSchema = z.enum(['active', 'deletion_scheduled', 'deleted']);

export const ProfileDtoSchema = z.object({
  id: UuidSchema,
  displayName: z.string(),
  avatarFileId: UuidSchema.nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  emailVerifiedAt: IsoDateTimeSchema.nullable(),
  phoneVerifiedAt: IsoDateTimeSchema.nullable(),
  preferences: PreferencesDtoSchema,
  marketingConsent: z.boolean(),
  status: ProfileStatusSchema,
  registeredAt: IsoDateTimeSchema.nullable(),
  deletionRequestedAt: IsoDateTimeSchema.nullable(),
  deletionScheduledFor: IsoDateTimeSchema.nullable(),
  version: z.number().int().positive(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type ProfileDto = z.infer<typeof ProfileDtoSchema>;

export const RegisterUserInputSchema = z.object({
  method: SignInMethodSchema,
  displayName: z.string().trim().min(1).max(80).optional(),
  email: EmailSchema.nullable().optional(),
  phone: PhoneSchema.nullable().optional(),
  locale: LocaleSchema.optional(),
  timezone: z.string().min(1).max(64).optional(),
});
export type RegisterUserInput = z.infer<typeof RegisterUserInputSchema>;

export const RegisterUserOutputSchema = z.object({
  profile: ProfileDtoSchema,
  created: z.boolean(),
});
export type RegisterUserOutput = z.infer<typeof RegisterUserOutputSchema>;

export const UpdateProfileInputSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  avatarFileId: UuidSchema.nullable().optional(),
  marketingConsent: z.boolean().optional(),
  /** Optimistic concurrency: the version the form loaded. */
  expectedVersion: z.number().int().positive(),
});
export type UpdateProfileInput = z.infer<typeof UpdateProfileInputSchema>;

export const AccountDeletionInputSchema = z.object({
  /** Recorded in the consent log, e.g. 'account_settings' or 'support'. */
  source: z.string().trim().min(1).max(60).default('account_settings'),
});
export type AccountDeletionInput = z.input<typeof AccountDeletionInputSchema>;

export const AccountDeletionOutputSchema = z.object({
  profile: ProfileDtoSchema,
  scheduledFor: IsoDateTimeSchema.nullable(),
});
export type AccountDeletionOutput = z.infer<typeof AccountDeletionOutputSchema>;

export const IsPlatformAdminInputSchema = z.object({ userId: UuidSchema.optional() });
export type IsPlatformAdminInput = z.infer<typeof IsPlatformAdminInputSchema>;

export const FinalizeAccountDeletionsInputSchema = z.object({
  limit: z.number().int().min(1).max(500).default(100),
});
export type FinalizeAccountDeletionsInput = z.input<typeof FinalizeAccountDeletionsInputSchema>;

export const FinalizeAccountDeletionsOutputSchema = z.object({
  finalized: z.array(UuidSchema),
  failed: z.array(z.object({ userId: UuidSchema, code: z.string() })),
});
export type FinalizeAccountDeletionsOutput = z.infer<typeof FinalizeAccountDeletionsOutputSchema>;
