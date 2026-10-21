import { z } from 'zod';
import { CATALOG_LIMITS, OPTION_NAME_MAX_LENGTH, OPTION_VALUE_MAX_LENGTH } from '../domain/types';
import {
  AltTextSchema,
  AttributesSchema,
  BasisPointsSchema,
  DecimalStringSchema,
  DescriptionSchema,
  EditableStatusSchema,
  ExpectedVersionSchema,
  IsoDateTimeSchema,
  MediaKindSchema,
  MoneyDtoSchema,
  NameSchema,
  ProductStatusSchema,
  ProductTypeSchema,
  SlugSchema,
  TagsSchema,
  UnitCodeSchema,
} from './schemas';

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export const TaxInputSchema = z.object({
  hsnSac: z.string().trim().max(8).nullable().default(null),
  taxRateBasisPoints: BasisPointsSchema.default(0),
  cessBasisPoints: BasisPointsSchema.default(0),
  isTaxInclusive: z.boolean().default(false),
});
export type TaxInput = z.input<typeof TaxInputSchema>;

/** A tax patch: absent fields keep their value (Zod applies defaults inside `.partial()`, so no defaults here). */
export const TaxPatchInputSchema = z.object({
  hsnSac: z.string().trim().max(8).nullable().optional(),
  taxRateBasisPoints: BasisPointsSchema.optional(),
  cessBasisPoints: BasisPointsSchema.optional(),
  isTaxInclusive: z.boolean().optional(),
});
export type TaxPatchInput = z.input<typeof TaxPatchInputSchema>;

export const PriceTierInputSchema = z.object({
  minQuantity: z.number().int().positive(),
  price: MoneyDtoSchema,
});

export const PricingInputSchema = z.object({
  currency: z.string().length(3).default('INR'),
  mrp: MoneyDtoSchema.nullable().default(null),
  selling: MoneyDtoSchema,
  cost: MoneyDtoSchema.nullable().default(null),
  wholesaleTiers: z.array(PriceTierInputSchema).max(CATALOG_LIMITS.maxPriceTiers).default([]),
});
export type PricingInput = z.input<typeof PricingInputSchema>;

export const OptionAxisInputSchema = z.object({
  name: z.string().trim().min(1).max(OPTION_NAME_MAX_LENGTH),
  values: z
    .array(z.string().trim().min(1).max(OPTION_VALUE_MAX_LENGTH))
    .min(1)
    .max(CATALOG_LIMITS.maxOptionValues),
});
export type OptionAxisInput = z.input<typeof OptionAxisInputSchema>;

export const VariantInputSchema = z.object({
  /** Present when the variant already exists; its id survives the update. */
  id: z.uuid().optional(),
  name: z.string().trim().max(CATALOG_LIMITS.maxNameLength).nullable().optional(),
  options: z.record(z.string(), z.string()).optional(),
  sku: z.string().trim().max(CATALOG_LIMITS.maxSkuLength).nullable().optional(),
  barcode: z.string().trim().max(CATALOG_LIMITS.maxBarcodeLength).nullable().optional(),
  pricing: PricingInputSchema,
  isDefault: z.boolean().optional(),
  trackInventory: z.boolean().optional(),
  /** Decimal string in the product unit; null clears the threshold. */
  reorderLevel: DecimalStringSchema.nullable().optional(),
});
export type VariantInput = z.input<typeof VariantInputSchema>;

export const MediaInputSchema = z.object({
  fileId: z.uuid(),
  kind: MediaKindSchema.default('image'),
  altText: AltTextSchema.optional(),
  isPrimary: z.boolean().optional(),
});
export type MediaInput = z.input<typeof MediaInputSchema>;

const detailFields = {
  type: ProductTypeSchema.default('product'),
  name: NameSchema,
  /** Omitted: derived from the name and made unique within the organization. */
  slug: SlugSchema.optional(),
  description: DescriptionSchema.default(null),
  categoryId: z.uuid().nullable().default(null),
  tags: TagsSchema.default([]),
  tax: TaxInputSchema.prefault({}),
  unit: UnitCodeSchema.default('pcs'),
  attributes: AttributesSchema.default({}),
};

export const ProductInputSchema = z.object({
  ...detailFields,
  status: EditableStatusSchema.default('active'),
  hasVariants: z.boolean().default(false),
  optionAxes: z.array(OptionAxisInputSchema).max(CATALOG_LIMITS.maxOptionAxes).default([]),
  variants: z.array(VariantInputSchema).min(1).max(CATALOG_LIMITS.maxVariants),
  media: z.array(MediaInputSchema).max(CATALOG_LIMITS.maxMedia).default([]),
  /** Makes a retried create a no-op that returns the first product. */
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});
export type ProductInput = z.input<typeof ProductInputSchema>;

/** A patch: fields left out keep their current value. */
export const UpdateProductInputSchema = z.object({
  productId: z.uuid(),
  expectedVersion: ExpectedVersionSchema,
  type: ProductTypeSchema.optional(),
  name: NameSchema.optional(),
  slug: SlugSchema.optional(),
  description: DescriptionSchema.optional(),
  categoryId: z.uuid().nullable().optional(),
  tags: TagsSchema.optional(),
  tax: TaxPatchInputSchema.optional(),
  unit: UnitCodeSchema.optional(),
  attributes: AttributesSchema.optional(),
  status: EditableStatusSchema.optional(),
});
export type UpdateProductInput = z.input<typeof UpdateProductInputSchema>;

export const ProductRefInputSchema = z.object({
  productId: z.uuid(),
  expectedVersion: ExpectedVersionSchema.optional(),
});
export type ProductRefInput = z.input<typeof ProductRefInputSchema>;

export const SetVariantsInputSchema = z.object({
  productId: z.uuid(),
  expectedVersion: ExpectedVersionSchema,
  hasVariants: z.boolean(),
  optionAxes: z.array(OptionAxisInputSchema).max(CATALOG_LIMITS.maxOptionAxes).default([]),
  variants: z.array(VariantInputSchema).min(1).max(CATALOG_LIMITS.maxVariants),
});
export type SetVariantsInput = z.input<typeof SetVariantsInputSchema>;

export const SetPricingInputSchema = z.object({
  productId: z.uuid(),
  expectedVersion: ExpectedVersionSchema,
  entries: z
    .array(z.object({ variantId: z.uuid(), pricing: PricingInputSchema }))
    .min(1)
    .max(CATALOG_LIMITS.maxVariants),
});
export type SetPricingInput = z.input<typeof SetPricingInputSchema>;

export const UploadMediaInputSchema = z.object({
  productId: z.uuid(),
  expectedVersion: ExpectedVersionSchema,
  /** The full list in display order; the flagged (or first) image becomes primary. */
  media: z.array(MediaInputSchema).max(CATALOG_LIMITS.maxMedia),
});
export type UploadMediaInput = z.input<typeof UploadMediaInputSchema>;

export const PublishProductInputSchema = z.object({
  productId: z.uuid(),
  featured: z.boolean().default(false),
});
export type PublishProductInput = z.input<typeof PublishProductInputSchema>;

export const UnpublishProductInputSchema = z.object({ productId: z.uuid() });
export type UnpublishProductInput = z.input<typeof UnpublishProductInputSchema>;

export const FeatureProductInputSchema = z.object({
  productId: z.uuid(),
  featured: z.boolean(),
});
export type FeatureProductInput = z.input<typeof FeatureProductInputSchema>;

// ---------------------------------------------------------------------------
// Outputs
// ---------------------------------------------------------------------------

export const TaxDtoSchema = z.object({
  hsnSac: z.string().nullable(),
  taxRateBasisPoints: z.number().int(),
  cessBasisPoints: z.number().int(),
  isTaxInclusive: z.boolean(),
});
export type TaxDto = z.infer<typeof TaxDtoSchema>;

export const PriceTierDtoSchema = z.object({
  minQuantity: z.number().int().positive(),
  price: MoneyDtoSchema,
});

export const PricingDtoSchema = z.object({
  currency: z.string().length(3),
  mrp: MoneyDtoSchema.nullable(),
  selling: MoneyDtoSchema,
  cost: MoneyDtoSchema.nullable(),
  wholesaleTiers: z.array(PriceTierDtoSchema),
});
export type PricingDto = z.infer<typeof PricingDtoSchema>;

export const VariantDtoSchema = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  options: z.record(z.string(), z.string()),
  sku: z.string().nullable(),
  barcode: z.string().nullable(),
  pricing: PricingDtoSchema,
  isDefault: z.boolean(),
  isActive: z.boolean(),
  trackInventory: z.boolean(),
  reorderLevel: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type VariantDto = z.infer<typeof VariantDtoSchema>;

export const MediaDtoSchema = z.object({
  id: z.uuid(),
  fileId: z.uuid(),
  kind: MediaKindSchema,
  sortOrder: z.number().int().nonnegative(),
  altText: z.string().nullable(),
  isPrimary: z.boolean(),
});
export type MediaDto = z.infer<typeof MediaDtoSchema>;

export const OptionAxisDtoSchema = z.object({ name: z.string(), values: z.array(z.string()) });

export const ProductDtoSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  type: ProductTypeSchema,
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  status: ProductStatusSchema,
  categoryId: z.uuid().nullable(),
  tags: z.array(z.string()),
  tax: TaxDtoSchema,
  unit: UnitCodeSchema,
  attributes: z.record(z.string(), z.string()),
  hasVariants: z.boolean(),
  optionAxes: z.array(OptionAxisDtoSchema),
  isPublished: z.boolean(),
  isFeatured: z.boolean(),
  publishedAt: IsoDateTimeSchema.nullable(),
  primaryImageFileId: z.uuid().nullable(),
  variants: z.array(VariantDtoSchema),
  media: z.array(MediaDtoSchema),
  version: z.number().int().positive(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
  deletedAt: IsoDateTimeSchema.nullable(),
});
export type ProductDto = z.infer<typeof ProductDtoSchema>;

export const ProductPageDtoSchema = z.object({
  items: z.array(ProductDtoSchema),
  nextCursor: z.string().nullable(),
  total: z.number().int().nonnegative().optional(),
});
export type ProductPageDto = z.infer<typeof ProductPageDtoSchema>;

/** The frozen facts a document line copies; see `ProductSnapshot`. */
export const ProductSnapshotDtoSchema = z.object({
  productId: z.uuid(),
  variantId: z.uuid(),
  type: ProductTypeSchema,
  name: z.string(),
  variantName: z.string().nullable(),
  displayName: z.string(),
  sku: z.string().nullable(),
  barcode: z.string().nullable(),
  hsnSac: z.string().nullable(),
  unit: UnitCodeSchema,
  taxRateBasisPoints: z.number().int(),
  cessBasisPoints: z.number().int(),
  isTaxInclusive: z.boolean(),
  sellingPrice: MoneyDtoSchema,
  mrp: MoneyDtoSchema.nullable(),
  costPrice: MoneyDtoSchema.nullable(),
  wholesaleTiers: z.array(PriceTierDtoSchema),
  categoryId: z.uuid().nullable(),
  categoryPath: z.string().nullable(),
});
export type ProductSnapshotDto = z.infer<typeof ProductSnapshotDtoSchema>;

export const ProductSearchHitDtoSchema = z.object({
  productId: z.uuid(),
  variantId: z.uuid(),
  name: z.string(),
  variantName: z.string().nullable(),
  sku: z.string().nullable(),
  barcode: z.string().nullable(),
  unit: UnitCodeSchema,
  sellingPrice: MoneyDtoSchema,
  primaryImageFileId: z.uuid().nullable(),
  score: z.number().min(0).max(1),
});
export type ProductSearchHitDto = z.infer<typeof ProductSearchHitDtoSchema>;
