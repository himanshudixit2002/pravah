import type { DomainError } from '@pravah/kernel';

/** The parts of a product payload an error can point into. */
export interface ProductErrorContext {
  readonly variants?: readonly { readonly sku?: string | null | undefined; readonly barcode?: string | null | undefined }[] | undefined;
}

const normalizeSku = (sku: string | null | undefined): string => sku?.trim().toUpperCase() ?? '';
const normalizeBarcode = (barcode: string | null | undefined): string => barcode?.trim() ?? '';

/** Error codes that belong to one form field of the product editor. */
const FIELD_OF_CODE: Readonly<Record<string, string>> = {
  CATALOG_SLUG_TAKEN: 'slug',
  CATALOG_INVALID_SLUG: 'slug',
  CATALOG_CATEGORY_NOT_FOUND: 'categoryId',
  CATALOG_FILE_NOT_FOUND: 'media',
  CATALOG_INVALID_MEDIA: 'media',
  CATALOG_MEDIA_REQUIRED: 'media',
  CATALOG_INVALID_OPTIONS: 'optionAxes',
  CATALOG_DUPLICATE_VARIANT: 'variants',
  CATALOG_TOO_MANY_VARIANTS: 'variants',
  CATALOG_NO_VARIANTS: 'variants',
};

/**
 * Points a catalog error at the editor field it is about, through `details.field` (which
 * `defineAction` turns into a field error): a taken SKU or barcode lands on the variant row that
 * holds it, a taken slug on the slug field. Errors that already name a field, or name none the
 * editor shows, are returned unchanged.
 */
export function withProductField(error: DomainError, context: ProductErrorContext): DomainError {
  if (typeof error.details.field === 'string' && error.details.field !== '') return error;
  const variants = context.variants ?? [];
  if (error.code === 'CATALOG_SKU_TAKEN' && typeof error.details.sku === 'string') {
    const sku = normalizeSku(error.details.sku);
    const index = variants.findIndex((variant) => normalizeSku(variant.sku) === sku);
    if (index !== -1) return error.withDetails({ field: `variants.${index}.sku` });
  }
  if (error.code === 'CATALOG_BARCODE_TAKEN' && typeof error.details.barcode === 'string') {
    const barcode = normalizeBarcode(error.details.barcode);
    const index = variants.findIndex((variant) => normalizeBarcode(variant.barcode) === barcode);
    if (index !== -1) return error.withDetails({ field: `variants.${index}.barcode` });
  }
  const field = FIELD_OF_CODE[error.code];
  return field === undefined ? error : error.withDetails({ field });
}
