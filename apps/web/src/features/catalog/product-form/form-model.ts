import type {
  MediaInput,
  OptionAxisInput,
  ProductDto,
  ProductInput,
  UpdateProductInput,
  VariantInput,
} from '@pravah/catalog';
import {
  ALT_TEXT_MAX_LENGTH,
  ATTRIBUTE_KEY_MAX_LENGTH,
  CATALOG_LIMITS,
  NameSchema,
  OPTION_NAME_MAX_LENGTH,
  OPTION_VALUE_MAX_LENGTH,
  SLUG_MAX_LENGTH,
  SLUG_PATTERN,
  isValidHsnSac,
} from '@pravah/catalog';
import { UNIT_CODES, type UnitCode } from '@pravah/kernel';
import { z } from 'zod';
import { compareMinorUnits, isMinorUnits, toMoneyValue } from '../shared/minor-units';
import { usableAxes, variantLabel, withSingleDefault, type AxisDraft } from './variant-grid';

/**
 * The product editor's form model. Field values stay close to what the inputs report (money as
 * minor-unit strings from `MoneyInput`, rates in basis points, text as typed); the mappers at the
 * bottom turn them into the catalog contracts (`ProductInput`, `UpdateProductInput`, ...).
 *
 * Validation messages are stable codes: `errors.<CODE>` (catalog and generic field codes) or
 * `dashboard.catalog.validation.<CODE>` for rules that only the editor states.
 */
export const VALIDATION_CODES = {
  required: 'FIELD_REQUIRED',
  invalid: 'FIELD_INVALID',
  sellingAboveMrp: 'CATALOG_SELLING_ABOVE_MRP',
  invalidSlug: 'CATALOG_INVALID_SLUG',
  duplicateSku: 'DUPLICATE_SKU',
  duplicateBarcode: 'DUPLICATE_BARCODE',
  tierOrder: 'TIER_QUANTITY_ORDER',
  hsnInvalid: 'HSN_INVALID',
  sacInvalid: 'SAC_INVALID',
  axisNameRequired: 'AXIS_NAME_REQUIRED',
  axisNameDuplicate: 'AXIS_NAME_DUPLICATE',
  axisValuesRequired: 'AXIS_VALUES_REQUIRED',
  variantsRequired: 'VARIANTS_REQUIRED',
  tooManyVariants: 'CATALOG_TOO_MANY_VARIANTS',
  attributeKeyRequired: 'ATTRIBUTE_KEY_REQUIRED',
  attributeKeyDuplicate: 'ATTRIBUTE_KEY_DUPLICATE',
} as const;

const MinorUnitsSchema = z.string().regex(/^\d+$/, VALIDATION_CODES.invalid);
const DECIMAL_OR_EMPTY = /^(?:\d+(?:\.\d{1,3})?)?$/;

export const PriceTierRowSchema = z.object({
  minQuantity: z.number().int(VALIDATION_CODES.invalid).positive().nullable(),
  price: MinorUnitsSchema.nullable(),
});
export type PriceTierRow = z.infer<typeof PriceTierRowSchema>;

export const VariantRowSchema = z.object({
  /** The stored variant's id; `null` for a variant this save creates. */
  id: z.string().nullable(),
  options: z.record(z.string(), z.string()),
  name: z.string().trim().max(CATALOG_LIMITS.maxNameLength),
  sku: z.string().trim().max(CATALOG_LIMITS.maxSkuLength),
  barcode: z.string().trim().max(CATALOG_LIMITS.maxBarcodeLength),
  mrp: MinorUnitsSchema.nullable(),
  selling: MinorUnitsSchema.nullable(),
  cost: MinorUnitsSchema.nullable(),
  tiers: z.array(PriceTierRowSchema).max(CATALOG_LIMITS.maxPriceTiers),
  isDefault: z.boolean(),
  trackInventory: z.boolean(),
  reorderLevel: z.string().trim().regex(DECIMAL_OR_EMPTY, VALIDATION_CODES.invalid),
});
export type VariantRow = z.infer<typeof VariantRowSchema>;

export const OptionAxisRowSchema = z.object({
  name: z.string().max(OPTION_NAME_MAX_LENGTH),
  values: z
    .array(z.string().trim().min(1).max(OPTION_VALUE_MAX_LENGTH))
    .max(CATALOG_LIMITS.maxOptionValues),
});
export type OptionAxisRow = z.infer<typeof OptionAxisRowSchema>;

export const MediaRowSchema = z.object({
  fileId: z.string(),
  kind: z.enum(['image', 'video']),
  altText: z.string().max(ALT_TEXT_MAX_LENGTH),
  /** A preview URL for the editor only; never sent to the server. */
  previewUrl: z.string().nullable(),
});
export type MediaRow = z.infer<typeof MediaRowSchema>;

export const AttributeRowSchema = z.object({
  key: z.string().trim().max(ATTRIBUTE_KEY_MAX_LENGTH),
  value: z.string().trim().max(CATALOG_LIMITS.maxAttributeLength),
});
export type AttributeRow = z.infer<typeof AttributeRowSchema>;

/**
 * Selling price required; selling ≤ MRP; wholesale tiers complete, strictly increasing in quantity
 * and never above the MRP (the same rules as the catalog's `validatePricing`).
 */
export function checkPricing(
  row: Pick<VariantRow, 'mrp' | 'selling' | 'tiers'>,
  addIssue: (path: readonly (string | number)[], code: string) => void,
): void {
  const mrp = isMinorUnits(row.mrp) ? row.mrp : null;
  if (!isMinorUnits(row.selling)) addIssue(['selling'], VALIDATION_CODES.required);
  else if (mrp !== null && compareMinorUnits(row.selling, mrp) > 0) {
    addIssue(['selling'], VALIDATION_CODES.sellingAboveMrp);
  }
  let previous = 0;
  row.tiers.forEach((tier, index) => {
    if (tier.minQuantity === null) addIssue(['tiers', index, 'minQuantity'], 'FIELD_REQUIRED');
    else if (tier.minQuantity <= previous) {
      addIssue(['tiers', index, 'minQuantity'], VALIDATION_CODES.tierOrder);
    }
    previous = Math.max(previous, tier.minQuantity ?? previous);
    if (!isMinorUnits(tier.price)) addIssue(['tiers', index, 'price'], VALIDATION_CODES.required);
    else if (mrp !== null && compareMinorUnits(tier.price, mrp) > 0) {
      addIssue(['tiers', index, 'price'], VALIDATION_CODES.sellingAboveMrp);
    }
  });
}

const fold = (value: string): string => value.trim().toLowerCase();

export const ProductFormSchema = z
  .object({
    type: z.enum(['product', 'service']),
    name: NameSchema,
    slug: z.string().trim().max(SLUG_MAX_LENGTH),
    description: z.string().max(CATALOG_LIMITS.maxDescriptionLength),
    status: z.enum(['draft', 'active']),
    categoryId: z.string().nullable(),
    tags: z.array(z.string()).max(CATALOG_LIMITS.maxTags),
    unit: z.enum(UNIT_CODES),
    attributes: z.array(AttributeRowSchema).max(CATALOG_LIMITS.maxAttributes),
    hsnSac: z.string().trim().max(8),
    taxRateBasisPoints: z.number().int().min(0).max(10_000),
    cessBasisPoints: z.number().int().min(0).max(10_000),
    isTaxInclusive: z.boolean(),
    hasVariants: z.boolean(),
    optionAxes: z.array(OptionAxisRowSchema).max(CATALOG_LIMITS.maxOptionAxes),
    variants: z.array(VariantRowSchema).max(CATALOG_LIMITS.maxVariants),
    media: z.array(MediaRowSchema).max(CATALOG_LIMITS.maxMedia),
    primaryFileId: z.string().nullable(),
    isPublished: z.boolean(),
    isFeatured: z.boolean(),
    collectionIds: z.array(z.string()),
  })
  .superRefine((values, ctx) => {
    const issue = (path: readonly (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path: [...path], message });

    if (values.slug !== '' && !SLUG_PATTERN.test(values.slug)) {
      issue(['slug'], VALIDATION_CODES.invalidSlug);
    }
    if (values.hsnSac !== '' && !isValidHsnSac(values.hsnSac, values.type)) {
      issue(
        ['hsnSac'],
        values.type === 'service' ? VALIDATION_CODES.sacInvalid : VALIDATION_CODES.hsnInvalid,
      );
    }

    const attributeKeys = new Set<string>();
    values.attributes.forEach((attribute, index) => {
      if (attribute.key === '' && attribute.value === '') return;
      if (attribute.key === '') issue(['attributes', index, 'key'], VALIDATION_CODES.attributeKeyRequired);
      else if (attributeKeys.has(fold(attribute.key))) {
        issue(['attributes', index, 'key'], VALIDATION_CODES.attributeKeyDuplicate);
      }
      attributeKeys.add(fold(attribute.key));
    });

    if (values.hasVariants) {
      const names = new Set<string>();
      if (values.optionAxes.length === 0) issue(['optionAxes'], VALIDATION_CODES.axisValuesRequired);
      values.optionAxes.forEach((axis, index) => {
        if (axis.name.trim() === '') issue(['optionAxes', index, 'name'], VALIDATION_CODES.axisNameRequired);
        else if (names.has(fold(axis.name))) {
          issue(['optionAxes', index, 'name'], VALIDATION_CODES.axisNameDuplicate);
        }
        names.add(fold(axis.name));
        if (axis.values.length === 0) {
          issue(['optionAxes', index, 'values'], VALIDATION_CODES.axisValuesRequired);
        }
      });
    }
    if (values.variants.length === 0) issue(['variants'], VALIDATION_CODES.variantsRequired);

    const skus = new Map<string, number>();
    const barcodes = new Map<string, number>();
    values.variants.forEach((variant, index) => {
      checkPricing(variant, (path, code) => issue(['variants', index, ...path], code));
      const sku = variant.sku.trim().toUpperCase();
      if (sku !== '') {
        if (skus.has(sku)) issue(['variants', index, 'sku'], VALIDATION_CODES.duplicateSku);
        skus.set(sku, index);
      }
      const barcode = variant.barcode.trim();
      if (barcode !== '') {
        if (barcodes.has(barcode)) {
          issue(['variants', index, 'barcode'], VALIDATION_CODES.duplicateBarcode);
        }
        barcodes.set(barcode, index);
      }
    });
  });

/** Field values; the schema only trims, so what `handleSubmit` receives has the same shape. */
export type ProductFormValues = z.input<typeof ProductFormSchema>;

export interface FormDefaults {
  readonly unit: UnitCode;
}

/** A blank variant row with the given options (and, for a new combination, the template's prices). */
export function blankVariantRow(
  options: Record<string, string> = {},
  template?: Pick<VariantRow, 'mrp' | 'selling' | 'cost' | 'trackInventory'>,
): VariantRow {
  return {
    id: null,
    options,
    name: '',
    sku: '',
    barcode: '',
    mrp: template?.mrp ?? null,
    selling: template?.selling ?? null,
    cost: template?.cost ?? null,
    tiers: [],
    isDefault: false,
    trackInventory: template?.trackInventory ?? true,
    reorderLevel: '',
  };
}

/** The form for a new product: one default variant, active, no options. */
export function emptyProductForm(defaults: FormDefaults): ProductFormValues {
  return {
    type: 'product',
    name: '',
    slug: '',
    description: '',
    status: 'active',
    categoryId: null,
    tags: [],
    unit: defaults.unit,
    attributes: [],
    hsnSac: '',
    taxRateBasisPoints: 0,
    cessBasisPoints: 0,
    isTaxInclusive: false,
    hasVariants: false,
    optionAxes: [],
    variants: [{ ...blankVariantRow(), isDefault: true }],
    media: [],
    primaryFileId: null,
    isPublished: false,
    isFeatured: false,
    collectionIds: [],
  };
}

export interface ProductFormContext {
  /** Preview URLs of the product's media files, by file id. */
  readonly mediaUrls: Readonly<Record<string, string | null>>;
  /** Collections the product belongs to. */
  readonly collectionIds: readonly string[];
}

/** An editable form for a stored product. Retired variants are not shown (they stay retired). */
export function productToForm(product: ProductDto, context: ProductFormContext): ProductFormValues {
  const variants = product.variants
    .filter((variant) => variant.isActive)
    .map(
      (variant): VariantRow => ({
        id: variant.id,
        options: { ...variant.options },
        name: variant.name ?? '',
        sku: variant.sku ?? '',
        barcode: variant.barcode ?? '',
        mrp: variant.pricing.mrp?.amount ?? null,
        selling: variant.pricing.selling.amount,
        cost: variant.pricing.cost?.amount ?? null,
        tiers: variant.pricing.wholesaleTiers.map((tier) => ({
          minQuantity: tier.minQuantity,
          price: tier.price.amount,
        })),
        isDefault: variant.isDefault,
        trackInventory: variant.trackInventory,
        reorderLevel: variant.reorderLevel ?? '',
      }),
    );
  return {
    type: product.type,
    name: product.name,
    slug: product.slug,
    description: product.description ?? '',
    status: product.status === 'archived' ? 'draft' : product.status,
    categoryId: product.categoryId,
    tags: [...product.tags],
    unit: product.unit,
    attributes: Object.entries(product.attributes).map(([key, value]) => ({ key, value })),
    hsnSac: product.tax.hsnSac ?? '',
    taxRateBasisPoints: product.tax.taxRateBasisPoints,
    cessBasisPoints: product.tax.cessBasisPoints,
    isTaxInclusive: product.tax.isTaxInclusive,
    hasVariants: product.hasVariants,
    optionAxes: product.optionAxes.map((axis) => ({ name: axis.name, values: [...axis.values] })),
    variants: withSingleDefault(variants),
    media: [...product.media]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((media) => ({
        fileId: media.fileId,
        kind: media.kind,
        altText: media.altText ?? '',
        previewUrl: context.mediaUrls[media.fileId] ?? null,
      })),
    primaryFileId: product.media.find((media) => media.isPrimary)?.fileId ?? null,
    isPublished: product.isPublished,
    isFeatured: product.isFeatured,
    collectionIds: [...context.collectionIds],
  };
}

// ---------------------------------------------------------------------------
// Form values → catalog contracts
// ---------------------------------------------------------------------------

function nullIfBlank(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function attributesRecord(rows: readonly AttributeRow[]): Record<string, string> {
  const record: Record<string, string> = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (key !== '') record[key] = row.value.trim();
  }
  return record;
}

function axesInput(values: ProductFormValues): OptionAxisInput[] {
  if (!values.hasVariants) return [];
  return usableAxes(values.optionAxes).map((axis) => ({ name: axis.name, values: [...axis.values] }));
}

function variantInput(
  row: VariantRow,
  axes: readonly AxisDraft[],
  hasVariants: boolean,
  currency: string,
): VariantInput {
  const options = hasVariants ? Object.fromEntries(axes.map((axis) => [axis.name, row.options[axis.name] ?? ''])) : {};
  const label = hasVariants ? variantLabel(options, axes) : '';
  const name = row.name.trim();
  return {
    ...(row.id === null ? {} : { id: row.id }),
    name: hasVariants && name !== '' && name !== label ? name : null,
    ...(hasVariants ? { options } : {}),
    sku: nullIfBlank(row.sku),
    barcode: nullIfBlank(row.barcode),
    pricing: {
      currency,
      mrp: toMoneyValue(row.mrp, currency),
      selling: toMoneyValue(row.selling, currency) ?? { amount: '0', currency },
      cost: toMoneyValue(row.cost, currency),
      wholesaleTiers: row.tiers.flatMap((tier) =>
        tier.minQuantity !== null && isMinorUnits(tier.price)
          ? [{ minQuantity: tier.minQuantity, price: { amount: tier.price, currency } }]
          : [],
      ),
    },
    isDefault: row.isDefault,
    trackInventory: row.trackInventory,
    reorderLevel: nullIfBlank(row.reorderLevel),
  };
}

export interface VariantsPayload {
  readonly hasVariants: boolean;
  readonly optionAxes: OptionAxisInput[];
  readonly variants: VariantInput[];
}

export function variantsPayload(values: ProductFormValues, currency: string): VariantsPayload {
  const axes = axesInput(values);
  return {
    hasVariants: values.hasVariants,
    optionAxes: axes,
    variants: values.variants.map((row) => variantInput(row, axes, values.hasVariants, currency)),
  };
}

export function mediaPayload(values: Pick<ProductFormValues, 'media' | 'primaryFileId'>): MediaInput[] {
  const primary =
    values.media.find((media) => media.fileId === values.primaryFileId && media.kind === 'image') ??
    values.media.find((media) => media.kind === 'image');
  return values.media.map((media) => ({
    fileId: media.fileId,
    kind: media.kind,
    altText: nullIfBlank(media.altText),
    isPrimary: media.fileId === primary?.fileId,
  }));
}

/** The details a product update patches (everything except variants, media and showcase). */
export interface DetailsPayload {
  readonly type: ProductFormValues['type'];
  readonly name: string;
  readonly description: string | null;
  readonly categoryId: string | null;
  readonly tags: string[];
  readonly tax: {
    readonly hsnSac: string | null;
    readonly taxRateBasisPoints: number;
    readonly cessBasisPoints: number;
    readonly isTaxInclusive: boolean;
  };
  readonly unit: UnitCode;
  readonly attributes: Record<string, string>;
  readonly status: ProductFormValues['status'];
}

export function detailsPayload(values: ProductFormValues): DetailsPayload {
  return {
    type: values.type,
    name: values.name.trim(),
    description: nullIfBlank(values.description),
    categoryId: values.categoryId,
    tags: [...values.tags],
    tax: {
      hsnSac: nullIfBlank(values.hsnSac),
      taxRateBasisPoints: values.taxRateBasisPoints,
      cessBasisPoints: values.cessBasisPoints,
      isTaxInclusive: values.isTaxInclusive,
    },
    unit: values.unit,
    attributes: attributesRecord(values.attributes),
    status: values.status,
  };
}

/** The `CreateProduct` input for a new product. */
export function toCreateInput(
  values: ProductFormValues,
  currency: string,
  idempotencyKey: string,
): ProductInput {
  const details = detailsPayload(values);
  const variants = variantsPayload(values, currency);
  const slug = nullIfBlank(values.slug);
  return {
    ...details,
    ...(slug === null ? {} : { slug }),
    hasVariants: variants.hasVariants,
    optionAxes: variants.optionAxes,
    variants: variants.variants,
    media: mediaPayload(values),
    idempotencyKey,
  };
}

export interface ShowcasePayload {
  readonly published: boolean;
  readonly featured: boolean;
}

export interface CollectionChanges {
  readonly add: string[];
  readonly remove: string[];
}

/** What a save of an existing product sends: only the parts that differ from the stored product. */
export interface UpdatePlan {
  readonly details: Omit<UpdateProductInput, 'productId' | 'expectedVersion'> | null;
  readonly variants: VariantsPayload | null;
  readonly media: MediaInput[] | null;
  readonly showcase: ShowcasePayload | null;
  readonly collections: CollectionChanges | null;
}

const same = (left: unknown, right: unknown): boolean =>
  JSON.stringify(left) === JSON.stringify(right);

/**
 * Compares the edited form with the stored product (mapped through the same functions, so
 * formatting differences never count as changes) and keeps the parts that changed.
 */
export function planUpdate(
  values: ProductFormValues,
  original: ProductFormValues,
  currency: string,
): UpdatePlan {
  const details = detailsPayload(values);
  const before = detailsPayload(original);
  const slug = values.slug.trim();
  const detailsChanged = !same(details, before) || slug !== original.slug.trim();
  const variants = variantsPayload(values, currency);
  const media = mediaPayload(values);
  const showcase = { published: values.isPublished, featured: values.isPublished && values.isFeatured };
  const originalShowcase = {
    published: original.isPublished,
    featured: original.isPublished && original.isFeatured,
  };
  const add = values.collectionIds.filter((id) => !original.collectionIds.includes(id));
  const remove = original.collectionIds.filter((id) => !values.collectionIds.includes(id));
  return {
    details: detailsChanged ? { ...details, ...(slug !== '' && slug !== original.slug.trim() ? { slug } : {}) } : null,
    variants: same(variants, variantsPayload(original, currency)) ? null : variants,
    media: same(media, mediaPayload(original)) ? null : media,
    showcase: same(showcase, originalShowcase) ? null : showcase,
    collections: add.length > 0 || remove.length > 0 ? { add, remove } : null,
  };
}

export function isEmptyPlan(plan: UpdatePlan): boolean {
  return (
    plan.details === null &&
    plan.variants === null &&
    plan.media === null &&
    plan.showcase === null &&
    plan.collections === null
  );
}
