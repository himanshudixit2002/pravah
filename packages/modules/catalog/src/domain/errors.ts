import { defineError } from '@pravah/kernel';

/** Expected failures of the catalog module. Codes are stable; the UI translates them. */
export const CatalogErrors = {
  ProductNotFound: defineError('CATALOG_PRODUCT_NOT_FOUND', 'Product not found'),
  VariantNotFound: defineError('CATALOG_VARIANT_NOT_FOUND', 'Product variant not found'),
  CategoryNotFound: defineError('CATALOG_CATEGORY_NOT_FOUND', 'Category not found'),
  CollectionNotFound: defineError('CATALOG_COLLECTION_NOT_FOUND', 'Collection not found'),
  SkuTaken: defineError('CATALOG_SKU_TAKEN', 'This SKU is already used by another product'),
  BarcodeTaken: defineError(
    'CATALOG_BARCODE_TAKEN',
    'This barcode is already used by another product',
  ),
  SlugTaken: defineError('CATALOG_SLUG_TAKEN', 'This URL slug is already in use'),
  InvalidSlug: defineError('CATALOG_INVALID_SLUG', 'Use lower-case letters, digits and dashes'),
  SellingAboveMrp: defineError(
    'CATALOG_SELLING_ABOVE_MRP',
    'The selling price cannot be higher than the MRP',
  ),
  InvalidPricing: defineError('CATALOG_INVALID_PRICING', 'Prices are invalid'),
  InvalidTax: defineError('CATALOG_INVALID_TAX', 'Tax details are invalid'),
  NoVariants: defineError('CATALOG_NO_VARIANTS', 'A product needs at least one active variant'),
  DefaultVariantMissing: defineError(
    'CATALOG_DEFAULT_VARIANT',
    'Exactly one active variant must be the default',
  ),
  InvalidOptions: defineError(
    'CATALOG_INVALID_OPTIONS',
    'Variant options do not match the option axes',
  ),
  DuplicateVariant: defineError(
    'CATALOG_DUPLICATE_VARIANT',
    'Two variants have the same option values',
  ),
  TooManyVariants: defineError('CATALOG_TOO_MANY_VARIANTS', 'Too many variants'),
  InvalidMedia: defineError('CATALOG_INVALID_MEDIA', 'Media list is invalid'),
  MediaRequired: defineError(
    'CATALOG_MEDIA_REQUIRED',
    'Add at least one image before publishing to the marketplace',
  ),
  NotPublishable: defineError(
    'CATALOG_NOT_PUBLISHABLE',
    'Only active products can be published to the marketplace',
  ),
  NotPublished: defineError('CATALOG_NOT_PUBLISHED', 'Publish the product before featuring it'),
  CategoryTooDeep: defineError(
    'CATALOG_CATEGORY_TOO_DEEP',
    'Categories can be nested at most four levels deep',
  ),
  CategoryCycle: defineError(
    'CATALOG_CATEGORY_CYCLE',
    'A category cannot be moved under itself or one of its descendants',
  ),
  InvalidVisibilityWindow: defineError(
    'CATALOG_INVALID_VISIBILITY_WINDOW',
    'The visibility window must end after it starts',
  ),
  ImportInvalid: defineError(
    'CATALOG_IMPORT_INVALID',
    'The import has errors; fix them in the preview and try again',
  ),
  ImportTooLarge: defineError('CATALOG_IMPORT_TOO_LARGE', 'The import has too many rows'),
  UnsupportedFormat: defineError(
    'CATALOG_UNSUPPORTED_FORMAT',
    'This spreadsheet format is not supported yet',
  ),
  MalformedSpreadsheet: defineError(
    'CATALOG_MALFORMED_SPREADSHEET',
    'The spreadsheet could not be read',
  ),
  FileNotFound: defineError('CATALOG_FILE_NOT_FOUND', 'One or more files were not found'),
  EmptyPatch: defineError('CATALOG_EMPTY_PATCH', 'Nothing to change'),
} as const;
