import {
  DOCUMENT_SERIES_KEYS,
  GstinSchema,
  PanSchema,
  SeriesFormatSchema,
  StateCodeSchema,
  TAX_ROUNDING_MODES,
  type DocumentSeriesSettings,
  type TaxSettings,
} from '@pravah/organizations';
import { z } from 'zod';

/**
 * Form schemas for the settings tabs. The business rules come from the organizations contracts
 * (prefix, GSTIN, PAN and state-code formats); these schemas add the form's shape (strings for
 * text inputs, empty = not set) and message keys from `dashboard.company.validation`. Form schemas
 * never change the value's type (React Hook Form's controllers are typed on one shape); the
 * `to*` converters turn submitted values into the module's DTO.
 */

const passes =
  (schema: z.ZodType) =>
  (value: string): boolean =>
    schema.safeParse(value).success;

const optionalCode = (schema: z.ZodType, message: string) =>
  z
    .string()
    .trim()
    .toUpperCase()
    .refine((value) => value === '' || passes(schema)(value), { message });

const SeriesRowSchema = z.object({
  prefix: z
    .string()
    .trim()
    .toUpperCase()
    .refine(passes(SeriesFormatSchema.shape.prefix), { message: 'SERIES_PREFIX_INVALID' }),
  padding: z.number().int().min(1).max(8),
  resetYearly: z.boolean(),
});

const seriesShape = Object.fromEntries(
  DOCUMENT_SERIES_KEYS.map((key) => [key, SeriesRowSchema]),
) as Record<(typeof DOCUMENT_SERIES_KEYS)[number], typeof SeriesRowSchema>;

/** Every series at once; prefixes must be unique (the numbering service keys on them). */
export const DocumentSeriesFormSchema = z.object(seriesShape).superRefine((value, ctx) => {
  const owners = new Map<string, string>();
  for (const key of DOCUMENT_SERIES_KEYS) {
    const prefix = value[key].prefix;
    if (owners.has(prefix)) {
      ctx.addIssue({ code: 'custom', path: [key, 'prefix'], message: 'SERIES_PREFIX_DUPLICATE' });
    } else {
      owners.set(prefix, key);
    }
  }
}) satisfies z.ZodType<DocumentSeriesSettings, unknown>;
export type DocumentSeriesFormValues = z.infer<typeof DocumentSeriesFormSchema>;

export const TaxFormSchema = z
  .object({
    gstin: optionalCode(GstinSchema, 'GSTIN_INVALID'),
    pan: optionalCode(PanSchema, 'PAN_INVALID'),
    stateCode: z
      .string()
      .trim()
      .refine((value) => value === '' || passes(StateCodeSchema)(value), {
        message: 'STATE_CODE_INVALID',
      }),
    compositionScheme: z.boolean(),
    roundingMode: z.enum(TAX_ROUNDING_MODES),
  })
  .superRefine((value, ctx) => {
    // A GSTIN starts with the state code of the registration; a mismatch is almost always a typo.
    if (value.gstin !== '' && value.stateCode !== '' && !value.gstin.startsWith(value.stateCode)) {
      ctx.addIssue({ code: 'custom', path: ['stateCode'], message: 'GSTIN_STATE_MISMATCH' });
    }
    if (value.gstin !== '' && value.pan !== '' && value.gstin.slice(2, 12) !== value.pan) {
      ctx.addIssue({ code: 'custom', path: ['pan'], message: 'GSTIN_PAN_MISMATCH' });
    }
  });
export type TaxFormValues = z.infer<typeof TaxFormSchema>;

/** Empty fields are "not set"; without a state, the GSTIN's first two digits are the state. */
export function toTaxSettings(value: TaxFormValues): TaxSettings {
  return {
    gstin: value.gstin || null,
    pan: value.pan || null,
    stateCode: value.stateCode || (value.gstin ? value.gstin.slice(0, 2) : null),
    compositionScheme: value.compositionScheme,
    roundingMode: value.roundingMode,
  };
}

export function toTaxFormValues(tax: TaxSettings): TaxFormValues {
  return {
    gstin: tax.gstin ?? '',
    pan: tax.pan ?? '',
    stateCode: tax.stateCode ?? '',
    compositionScheme: tax.compositionScheme,
    roundingMode: tax.roundingMode,
  };
}
