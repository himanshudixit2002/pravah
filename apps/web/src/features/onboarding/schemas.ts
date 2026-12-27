import { PlanCodeSchema } from '@pravah/billing-plans';
import { isValidHsnSac } from '@pravah/catalog';
import {
  CreateOrganizationInputSchema,
  HexColorSchema,
  OpeningHoursSchema,
} from '@pravah/organizations';
import { isIndianStateCode } from '@pravah/tax';
import { z } from 'zod';
import { isValidRange } from './lib/opening-hours';
import { slugFormatStatus } from './lib/slug';
import { isGstin, isPan, normalizeTaxId, panOfGstin } from './lib/tax-ids';
import { MAX_CATEGORIES, categoriesForType, isBusinessType } from './lib/taxonomy';

/**
 * Form schemas of the onboarding wizard. Rules come from the organizations, billing-plans and
 * catalog contracts (re-validated by their use cases); messages are keys of
 * `onboarding.validation`, translated by `OnboardingFormMessage`.
 */

const satisfies =
  (schema: z.ZodType) =>
  (value: unknown): boolean =>
    schema.safeParse(value).success;

const VersionSchema = z.number().int().nonnegative();

export const PlanStepSchema = z.object({
  planCode: z.string().refine(satisfies(PlanCodeSchema), 'PLAN_REQUIRED'),
  trial: z.boolean(),
});
export type PlanStepValues = z.input<typeof PlanStepSchema>;

export const BusinessStepSchema = z
  .object({
    businessType: z.string().refine(isBusinessType, 'TYPE_REQUIRED'),
    categoryKeys: z.array(z.string()).max(MAX_CATEGORIES, 'CATEGORIES_TOO_MANY'),
  })
  .refine(
    (value) =>
      !isBusinessType(value.businessType) ||
      categoriesForType(value.businessType, value.categoryKeys).length ===
        value.categoryKeys.length,
    { message: 'TYPE_REQUIRED', path: ['categoryKeys'] },
  );
export type BusinessStepValues = z.input<typeof BusinessStepSchema>;
export type BusinessStepOutput = z.output<typeof BusinessStepSchema>;

const DisplayNameSchema = z
  .string()
  .trim()
  .min(1, 'NAME_REQUIRED')
  .min(2, 'NAME_TOO_SHORT')
  .refine(satisfies(CreateOrganizationInputSchema.shape.displayName), 'NAME_TOO_LONG');

const LegalNameSchema = z.string().trim().max(200, 'NAME_TOO_LONG');

export const SlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .superRefine((slug, ctx) => {
    const status = slugFormatStatus(slug);
    if (status)
      ctx.addIssue({
        code: 'custom',
        message: status === 'reserved' ? 'SLUG_RESERVED' : 'SLUG_INVALID',
      });
  });

export const ProfileStepSchema = z.object({
  displayName: DisplayNameSchema,
  legalName: LegalNameSchema,
  slug: SlugSchema,
});
export type ProfileStepValues = z.input<typeof ProfileStepSchema>;
export type ProfileStepOutput = z.output<typeof ProfileStepSchema>;

/** Everything the set-up steps collected; submitted at once when the profile step creates the business. */
export const CreateBusinessSchema = z.object({
  ...PlanStepSchema.shape,
  businessType: BusinessStepSchema.shape.businessType,
  categoryKeys: BusinessStepSchema.shape.categoryKeys,
  ...ProfileStepSchema.shape,
});
export type CreateBusinessInput = z.output<typeof CreateBusinessSchema>;

/** After creation: the business type and profile stay editable (the slug does not). */
export const UpdateBusinessSchema = z.object({
  orgSlug: z.string().min(1).max(60),
  businessType: BusinessStepSchema.shape.businessType,
  categoryKeys: BusinessStepSchema.shape.categoryKeys,
  expectedVersion: VersionSchema,
});

export const UpdateProfileSchema = z.object({
  orgSlug: z.string().min(1).max(60),
  displayName: DisplayNameSchema,
  legalName: LegalNameSchema,
  expectedVersion: VersionSchema,
});

export const BrandingStepSchema = z.object({
  logoFileId: z.uuid().nullable(),
  brandColor: z
    .string()
    .trim()
    .refine((value) => value === '' || HexColorSchema.safeParse(value).success, 'COLOR_INVALID'),
});
export type BrandingStepValues = z.input<typeof BrandingStepSchema>;
export type BrandingStepOutput = z.output<typeof BrandingStepSchema>;

export const TaxStepSchema = z
  .object({
    gstin: z
      .string()
      .transform(normalizeTaxId)
      .refine((value) => value === '' || isGstin(value), 'GSTIN_INVALID'),
    pan: z
      .string()
      .transform(normalizeTaxId)
      .refine((value) => value === '' || isPan(value), 'PAN_INVALID'),
  })
  .refine((value) => !value.gstin || !value.pan || panOfGstin(value.gstin) === value.pan, {
    message: 'PAN_GSTIN_MISMATCH',
    path: ['pan'],
  });
export type TaxStepValues = z.input<typeof TaxStepSchema>;
export type TaxStepOutput = z.output<typeof TaxStepSchema>;

export const AddressStepSchema = z
  .object({
    line1: z.string().trim().min(1, 'LINE1_REQUIRED').max(200, 'NAME_TOO_LONG'),
    line2: z.string().trim().max(200, 'NAME_TOO_LONG'),
    city: z.string().trim().min(1, 'CITY_REQUIRED').max(100, 'NAME_TOO_LONG'),
    stateCode: z.string().refine(isIndianStateCode, 'STATE_REQUIRED'),
    postalCode: z
      .string()
      .trim()
      .regex(/^[1-9]\d{5}$/, 'PIN_INVALID'),
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
  })
  .refine((value) => (value.latitude === null) === (value.longitude === null), {
    message: 'COORDINATES_INVALID',
    path: ['latitude'],
  });
export type AddressStepValues = z.input<typeof AddressStepSchema>;
export type AddressStepOutput = z.output<typeof AddressStepSchema>;

const TimeRangeFieldSchema = z
  .object({ open: z.string(), close: z.string() })
  .refine(isValidRange, { message: 'TIME_RANGE_INVALID', path: ['close'] });

const DayHoursSchema = z.object({
  open: z.boolean(),
  ranges: z.array(TimeRangeFieldSchema).min(1).max(4),
});

export const HoursStepSchema = z.object({
  weekly: z.object({
    mon: DayHoursSchema,
    tue: DayHoursSchema,
    wed: DayHoursSchema,
    thu: DayHoursSchema,
    fri: DayHoursSchema,
    sat: DayHoursSchema,
    sun: DayHoursSchema,
  }),
});
export type HoursStepValues = z.input<typeof HoursStepSchema>;
export type HoursStepOutput = z.output<typeof HoursStepSchema>;

/** What the hours action receives: the stored shape, re-checked with the organizations contract. */
export const SaveHoursSchema = z.object({ openingHours: OpeningHoursSchema });

/** GST slabs offered for a first product (basis points); the catalog accepts any rate. */
export const GST_SLABS = [0, 500, 1200, 1800, 2800] as const;

export const ProductStepSchema = z
  .object({
    name: z.string().trim().min(1, 'NAME_REQUIRED').max(200, 'NAME_TOO_LONG'),
    type: z.enum(['product', 'service']),
    /** Paise as an integer string, from `MoneyInput` ('' while empty). */
    priceMinor: z.string().regex(/^[1-9]\d*$/, 'PRICE_INVALID'),
    taxRateBasisPoints: z
      .number()
      .int()
      .refine((rate) => (GST_SLABS as readonly number[]).includes(rate)),
    isTaxInclusive: z.boolean(),
    hsnSac: z.string().trim(),
  })
  .refine((value) => value.hsnSac === '' || isValidHsnSac(value.hsnSac, value.type), {
    message: 'HSN_INVALID',
    path: ['hsnSac'],
  });
export type ProductStepValues = z.input<typeof ProductStepSchema>;
export type ProductStepOutput = z.output<typeof ProductStepSchema>;
