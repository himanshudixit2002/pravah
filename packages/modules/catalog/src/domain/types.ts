import { type Id } from '@pravah/kernel';

export type ProductId = Id<'ProductId'>;
export type VariantId = Id<'VariantId'>;
export type CategoryId = Id<'CategoryId'>;
export type CollectionId = Id<'CollectionId'>;
export type MediaId = Id<'MediaId'>;
/** Files are owned by the files module; the catalog stores ids only (no foreign key, waves stay independent). */
export type FileId = Id<'FileId'>;

export const PRODUCT_TYPES = ['product', 'service'] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

export const PRODUCT_STATUSES = ['draft', 'active', 'archived'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const MEDIA_KINDS = ['image', 'video'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

export const PRODUCT_SORTS = ['newest', 'updated', 'name'] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];

export const IMPORT_MODES = ['preview', 'commit'] as const;
export type ImportMode = (typeof IMPORT_MODES)[number];

export const SPREADSHEET_FORMATS = ['csv', 'xlsx'] as const;
export type SpreadsheetFormat = (typeof SPREADSHEET_FORMATS)[number];

/** Hard caps shared by contracts, domain validation and the SQL functions. */
export const CATALOG_LIMITS = {
  maxCategoryDepth: 4,
  maxOptionAxes: 3,
  maxOptionValues: 50,
  maxVariants: 100,
  maxMedia: 12,
  maxTags: 30,
  maxTagLength: 40,
  maxNameLength: 200,
  maxDescriptionLength: 20_000,
  maxSkuLength: 64,
  maxBarcodeLength: 64,
  maxPriceTiers: 10,
  maxAttributes: 50,
  maxAttributeLength: 500,
  maxImportRows: 2000,
  maxBulkEditIds: 500,
  maxCollectionItems: 500,
  maxSnapshotIds: 200,
  maxSearchResults: 50,
  maxSlugAttempts: 50,
} as const;

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SLUG_MAX_LENGTH = 120;
/** Tags are lower-case words joined by dashes or spaces: "festive", "gift-pack". */
export const TAG_PATTERN = /^[a-z0-9][a-z0-9 _-]{0,39}$/;
/** HSN codes have 4, 6 or 8 digits; SAC codes have 6 digits and start with 99. */
export const HSN_PATTERN = /^\d{4}(?:\d{2}){0,2}$/;
export const SAC_PATTERN = /^99\d{4}$/;
export const OPTION_NAME_MAX_LENGTH = 40;
export const OPTION_VALUE_MAX_LENGTH = 60;
export const MAX_BASIS_POINTS = 10_000;
