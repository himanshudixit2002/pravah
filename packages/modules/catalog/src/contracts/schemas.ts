import { UNIT_CODES } from '@pravah/kernel';
import { z } from 'zod';
import { ALT_TEXT_MAX_LENGTH } from '../domain/media';
import { PRICE_FIELDS, PRICE_ROUNDINGS } from '../domain/pricing';
import {
  CATALOG_LIMITS,
  IMPORT_MODES,
  MAX_BASIS_POINTS,
  MEDIA_KINDS,
  PRODUCT_SORTS,
  PRODUCT_STATUSES,
  PRODUCT_TYPES,
  SLUG_MAX_LENGTH,
  SLUG_PATTERN,
  SPREADSHEET_FORMATS,
  TAG_PATTERN,
} from '../domain/types';

/** Money crosses process boundaries as minor units in a string plus an ISO 4217 code. */
export const MoneyDtoSchema = z.object({
  amount: z.string().regex(/^-?\d+$/, 'minor units as an integer string'),
  currency: z.string().length(3),
});
export type MoneyDto = z.infer<typeof MoneyDtoSchema>;

/** Quantities such as reorder levels travel as decimal strings ("2.5") in the product unit. */
export const DecimalStringSchema = z.string().regex(/^-?\d+(?:\.\d{1,3})?$/, 'a decimal number');

export const UnitCodeSchema = z.enum(UNIT_CODES);
export const ProductTypeSchema = z.enum(PRODUCT_TYPES);
export const ProductStatusSchema = z.enum(PRODUCT_STATUSES);
export const EditableStatusSchema = z.enum(['draft', 'active']);
export const MediaKindSchema = z.enum(MEDIA_KINDS);
export const ProductSortSchema = z.enum(PRODUCT_SORTS);
export const ImportModeSchema = z.enum(IMPORT_MODES);
export const SpreadsheetFormatSchema = z.enum(SPREADSHEET_FORMATS);
export const PriceFieldSchema = z.enum(PRICE_FIELDS);
export const PriceRoundingSchema = z.enum(PRICE_ROUNDINGS);

export const SlugSchema = z.string().trim().max(SLUG_MAX_LENGTH).regex(SLUG_PATTERN);
export const TagSchema = z.string().trim().max(CATALOG_LIMITS.maxTagLength).regex(TAG_PATTERN);
export const TagsSchema = z.array(z.string().trim()).max(CATALOG_LIMITS.maxTags);
export const BasisPointsSchema = z.number().int().min(0).max(MAX_BASIS_POINTS);
export const NameSchema = z.string().trim().min(1).max(CATALOG_LIMITS.maxNameLength);
export const DescriptionSchema = z.string().max(CATALOG_LIMITS.maxDescriptionLength).nullable();
export const AttributesSchema = z.record(z.string(), z.string());
export const AltTextSchema = z.string().max(ALT_TEXT_MAX_LENGTH).nullable();
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const ExpectedVersionSchema = z.number().int().positive();
