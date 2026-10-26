import { z } from 'zod';
import { SETTING_FIELDS, type GlobalSettings, type SettingField } from '../domain/settings';
import { IsoDateTimeSchema, MoneyDtoSchema, UuidSchema, VersionSchema } from './common';

const BasisPointsSchema = z.number().int().min(0).max(10_000);

/** One schema per setting; the admin form and `UpdateGlobalSettings` validate with these. */
export const SETTING_VALUE_SCHEMAS = {
  supportEmail: z.string().trim().toLowerCase().pipe(z.email()),
  supportPhone: z
    .string()
    .regex(/^\+[1-9]\d{6,14}$/, 'E.164, e.g. +919876543210')
    .nullable(),
  defaultTrialDays: z.number().int().min(0).max(365),
  fees: z.object({
    marketplaceCommissionBasisPoints: BasisPointsSchema,
    paymentProcessingBasisPoints: BasisPointsSchema,
    fixedFee: MoneyDtoSchema,
  }),
  maintenance: z.object({
    enabled: z.boolean(),
    message: z.string().trim().max(280).nullable(),
  }),
  reportRateLimitPerHour: z.number().int().min(1).max(100),
} as const satisfies Record<SettingField, z.ZodType>;

/** The whole settings object, for the admin settings form. */
export const GlobalSettingsSchema = z.object(SETTING_VALUE_SCHEMAS) satisfies z.ZodType<
  GlobalSettings,
  unknown
>;
export type GlobalSettingsValues = z.infer<typeof GlobalSettingsSchema>;

const changeOf = <F extends SettingField>(field: F) =>
  z.object({
    field: z.literal(field),
    value: SETTING_VALUE_SCHEMAS[field],
    /** The version the form loaded (0 when the setting was never written). */
    expectedVersion: VersionSchema,
  });

export const SettingChangeInputSchema = z.discriminatedUnion('field', [
  changeOf('supportEmail'),
  changeOf('supportPhone'),
  changeOf('defaultTrialDays'),
  changeOf('fees'),
  changeOf('maintenance'),
  changeOf('reportRateLimitPerHour'),
]);
export type SettingChangeInput = z.input<typeof SettingChangeInputSchema>;

export const UpdateGlobalSettingsInputSchema = z.object({
  changes: z
    .array(SettingChangeInputSchema)
    .min(1)
    .max(SETTING_FIELDS.length)
    .refine((changes) => new Set(changes.map((c) => c.field)).size === changes.length, {
      message: 'each setting at most once',
    }),
});
export type UpdateGlobalSettingsInput = z.input<typeof UpdateGlobalSettingsInputSchema>;

export const SettingMetaDtoSchema = z.object({
  field: z.enum(SETTING_FIELDS as [SettingField, ...SettingField[]]),
  key: z.string(),
  isPublic: z.boolean(),
  version: VersionSchema,
  updatedAt: IsoDateTimeSchema.nullable(),
  updatedBy: UuidSchema.nullable(),
});
export type SettingMetaDto = z.infer<typeof SettingMetaDtoSchema>;

export const GlobalSettingsDtoSchema = z.object({
  values: GlobalSettingsSchema,
  meta: z.array(SettingMetaDtoSchema),
});
export type GlobalSettingsDto = z.infer<typeof GlobalSettingsDtoSchema>;

/** What anyone may read (`platform_public_settings()`): support contacts, trial length, maintenance. */
export const PublicSettingsDtoSchema = GlobalSettingsSchema.pick({
  supportEmail: true,
  supportPhone: true,
  defaultTrialDays: true,
  maintenance: true,
});
export type PublicSettingsDto = z.infer<typeof PublicSettingsDtoSchema>;
