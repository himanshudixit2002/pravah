import { z } from 'zod';
import {
  DELIVERY_MODES,
  DIGEST_FREQUENCIES,
  DOCUMENT_SERIES_KEYS,
  TAX_ROUNDING_MODES,
  type DeliverySettings,
  type DocumentSeriesSettings,
  type FiscalSettings,
  type LocaleSettings,
  type NotificationPrefs,
  type PaymentTermsSettings,
  type SettingsSections,
  type TaxSettings,
  type TemplateSettings,
} from '../domain/settings';
import {
  SERIES_PADDING_MAX,
  SERIES_PADDING_MIN,
  SERIES_PREFIX_PATTERN,
} from '../domain/validation';
import {
  GstinSchema,
  IsoDateTimeSchema,
  PanSchema,
  StateCodeSchema,
  UuidSchema,
  VersionSchema,
} from './common';

export const SeriesFormatSchema = z.object({
  prefix: z.string().trim().toUpperCase().regex(SERIES_PREFIX_PATTERN),
  padding: z.number().int().min(SERIES_PADDING_MIN).max(SERIES_PADDING_MAX),
  resetYearly: z.boolean(),
});

const seriesShape = Object.fromEntries(
  DOCUMENT_SERIES_KEYS.map((k) => [k, SeriesFormatSchema]),
) as Record<(typeof DOCUMENT_SERIES_KEYS)[number], typeof SeriesFormatSchema>;

export const DocumentSeriesSettingsSchema = z.object(seriesShape) satisfies z.ZodType<
  DocumentSeriesSettings,
  unknown
>;

export const FiscalSettingsSchema = z.object({
  startMonth: z.number().int().min(1).max(12),
}) satisfies z.ZodType<FiscalSettings, unknown>;

export const TaxSettingsSchema = z.object({
  gstin: GstinSchema.nullable(),
  pan: PanSchema.nullable(),
  stateCode: StateCodeSchema.nullable(),
  compositionScheme: z.boolean(),
  roundingMode: z.enum(TAX_ROUNDING_MODES),
}) satisfies z.ZodType<TaxSettings, unknown>;

export const LocaleSettingsSchema = z.object({
  currency: z.string().length(3),
  locale: z.string().min(2).max(20),
  timezone: z.string().min(1).max(60),
  dateFormat: z.string().min(1).max(20),
}) satisfies z.ZodType<LocaleSettings, unknown>;

export const PaymentTermsSettingsSchema = z.object({
  defaultDueDays: z.number().int().min(0).max(365),
  lateFeeBasisPoints: z.number().int().min(0).max(10_000).nullable(),
  notes: z.string().max(1000).nullable(),
}) satisfies z.ZodType<PaymentTermsSettings, unknown>;

export const DeliverySettingsSchema = z.object({
  mode: z.enum(DELIVERY_MODES),
  serviceAreas: z.array(z.string().max(100)).max(50),
  deliveryFeeMinor: z.number().int().min(0),
  minimumOrderMinor: z.number().int().min(0),
  currency: z.string().length(3),
}) satisfies z.ZodType<DeliverySettings, unknown>;

export const TemplateSettingsSchema = z.object({
  invoiceTemplateKey: z.string().min(2).max(40),
  showLogo: z.boolean(),
  footerNote: z.string().max(500).nullable(),
  termsAndConditions: z.string().max(5000).nullable(),
  signatureFileId: UuidSchema.nullable(),
}) satisfies z.ZodType<TemplateSettings, unknown>;

export const NotificationPrefsSchema = z.object({
  channels: z.object({
    email: z.boolean(),
    sms: z.boolean(),
    push: z.boolean(),
    whatsapp: z.boolean(),
  }),
  digest: z.enum(DIGEST_FREQUENCIES),
  lowStockAlerts: z.boolean(),
  dailySummary: z.boolean(),
  newOrderAlerts: z.boolean(),
}) satisfies z.ZodType<NotificationPrefs, unknown>;

export const SettingsSectionsSchema = z.object({
  documentSeries: DocumentSeriesSettingsSchema,
  fiscal: FiscalSettingsSchema,
  tax: TaxSettingsSchema,
  locale: LocaleSettingsSchema,
  paymentTerms: PaymentTermsSettingsSchema,
  delivery: DeliverySettingsSchema,
  templates: TemplateSettingsSchema,
  notificationPrefs: NotificationPrefsSchema,
}) satisfies z.ZodType<SettingsSections, unknown>;

/** One section at a time, with the version the client loaded (optimistic concurrency). */
export const UpdateSettingsInputSchema = z.discriminatedUnion('section', [
  z.object({
    section: z.literal('documentSeries'),
    value: DocumentSeriesSettingsSchema,
    expectedVersion: VersionSchema,
  }),
  z.object({
    section: z.literal('fiscal'),
    value: FiscalSettingsSchema,
    expectedVersion: VersionSchema,
  }),
  z.object({ section: z.literal('tax'), value: TaxSettingsSchema, expectedVersion: VersionSchema }),
  z.object({
    section: z.literal('locale'),
    value: LocaleSettingsSchema,
    expectedVersion: VersionSchema,
  }),
  z.object({
    section: z.literal('paymentTerms'),
    value: PaymentTermsSettingsSchema,
    expectedVersion: VersionSchema,
  }),
  z.object({
    section: z.literal('delivery'),
    value: DeliverySettingsSchema,
    expectedVersion: VersionSchema,
  }),
  z.object({
    section: z.literal('templates'),
    value: TemplateSettingsSchema,
    expectedVersion: VersionSchema,
  }),
  z.object({
    section: z.literal('notificationPrefs'),
    value: NotificationPrefsSchema,
    expectedVersion: VersionSchema,
  }),
]);
export type UpdateSettingsInput = z.infer<typeof UpdateSettingsInputSchema>;

export const SettingsDtoSchema = SettingsSectionsSchema.extend({
  organizationId: UuidSchema,
  sampleDataLoadedAt: IsoDateTimeSchema.nullable(),
  version: VersionSchema,
});
export type SettingsDto = z.infer<typeof SettingsDtoSchema>;
