/**
 * @pravah/catalog public API. Other modules import only from this file.
 * Products, variants, pricing, categories, media, collections, showcase and import/export.
 */
export const MODULE_NAME = 'catalog' as const;

// Domain
export {
  applyBulkEdit,
  isEmptyPatch,
  type BulkEditOutcome,
  type BulkEditPatch,
  type BulkPricePatch,
} from './domain/bulk-edit';
export {
  CATEGORY_NAME_MAX_LENGTH,
  CATEGORY_NAME_PATH_SEPARATOR,
  CATEGORY_PATH_SEPARATOR,
  Category,
  categoryNamePath,
  childPath,
  depthOf,
  descendantsOf,
  isDescendantPath,
  planMove,
  validateCategoryName,
  type CategoryPatch,
  type CategoryProps,
  type CreateCategoryInput as CreateCategoryProps,
  type MoveUpdate,
} from './domain/category';
export {
  COLLECTION_DESCRIPTION_MAX_LENGTH,
  COLLECTION_NAME_MAX_LENGTH,
  Collection,
  validateProductIds,
  validateVisibilityWindow,
  type CollectionPatch,
  type CollectionProps,
  type CreateCollectionInput as CreateCollectionProps,
} from './domain/collection';
export { CatalogErrors } from './domain/errors';
export { basisPointsToPercent, toExportRows, type ExportRow } from './domain/export-spec';
export {
  CATEGORY_TRAIL_SEPARATOR,
  IMPORT_COLUMNS,
  IMPORT_COLUMN_KEYS,
  LIST_SEPARATOR,
  formatOptions,
  groupImportRows,
  parseCategoryTrail,
  parseImportRecord,
  parseOptions,
  type ImportAction,
  type ImportColumn,
  type ImportIssue,
  type ImportProductGroup,
  type ImportRow,
  type ImportRowResult,
  type ImportVariant,
} from './domain/import-spec';
export {
  ALT_TEXT_MAX_LENGTH,
  buildMedia,
  hasImage,
  primaryImageOf,
  type MediaDraft,
  type ProductMediaProps,
} from './domain/media';
export {
  type BarcodeLookup,
  type CategoryRemoval,
  type CategoryRepository,
  type CollectionListOptions,
  type CollectionRepository,
  type FileLookup,
  type ImportOptions,
  type ParsedSheet,
  type ProductFilter,
  type ProductListQuery,
  type ProductRepository,
  type ProductSearch,
  type ProductSearchHit,
  type ProductSearchOptions,
  type SpreadsheetCodec,
  type WriteOptions,
} from './domain/ports';
export {
  PRICE_FIELDS,
  PRICE_ROUNDINGS,
  applyPercent,
  priceForQuantity,
  pricingEquals,
  validatePricing,
  type PriceField,
  type PriceRounding,
  type PriceTier,
  type Pricing,
} from './domain/pricing';
export {
  Product,
  type CreateProductInput as CreateProductProps,
  type MutationMeta,
  type PricingEntry,
  type ProductProps,
  type SetVariantsInput as SetVariantsProps,
} from './domain/product';
export {
  ATTRIBUTE_KEY_MAX_LENGTH,
  changedDetailFields,
  validateAttributes,
  validateDescription,
  validateDetails,
  validateName,
  validateTags,
  validateUnit,
  type ProductDetails,
} from './domain/product-details';
export { ProductSnapshot, type ProductSnapshotProps } from './domain/product-snapshot';
export { firstFreeSlug, isValidSlug, slugCandidate, slugify, validateSlug } from './domain/slug';
export {
  canTransition,
  eventForStatus,
  transition,
  type ProductTransitionEvent,
} from './domain/state-machine';
export { ZERO_TAX, isValidHsnSac, taxEquals, validateTax, type TaxProfile } from './domain/tax';
export {
  CATALOG_LIMITS,
  HSN_PATTERN,
  IMPORT_MODES,
  MAX_BASIS_POINTS,
  MEDIA_KINDS,
  OPTION_NAME_MAX_LENGTH,
  OPTION_VALUE_MAX_LENGTH,
  PRODUCT_SORTS,
  PRODUCT_STATUSES,
  PRODUCT_TYPES,
  SAC_PATTERN,
  SLUG_MAX_LENGTH,
  SLUG_PATTERN,
  SPREADSHEET_FORMATS,
  TAG_PATTERN,
  type CategoryId,
  type CollectionId,
  type FileId,
  type ImportMode,
  type MediaId,
  type MediaKind,
  type ProductId,
  type ProductSort,
  type ProductStatus,
  type ProductType,
  type SpreadsheetFormat,
  type VariantId,
} from './domain/types';
export {
  activeVariants,
  buildVariants,
  defaultVariant,
  normalizeBarcode,
  normalizeOptions,
  normalizeSku,
  optionsKey,
  validateOptionAxes,
  variantNameFromOptions,
  type BuildVariantsInput,
  type OptionAxis,
  type VariantDraft,
  type VariantOptions,
  type VariantProps,
} from './domain/variant';
export {
  FIXTURE_ACTOR,
  FIXTURE_NOW,
  FIXTURE_ORG,
  aDetails,
  aMeta,
  aPricing,
  aProduct,
  aVariantDraft,
  anImage,
  fixtureIds,
  type ProductFixtureOptions,
} from './domain/testing/fixtures';

// Application
export {
  loadCategory,
  loadCollection,
  loadProduct,
  mutationMeta,
  requireMember,
  requireProductsExist,
  requireVersion,
} from './application/access';
export { ArchiveProductUseCase } from './application/archive-product';
export { BulkEditUseCase } from './application/bulk-edit';
export { CreateCategoryUseCase } from './application/create-category';
export { CreateCollectionUseCase } from './application/create-collection';
export { CreateProductUseCase } from './application/create-product';
export { DeleteCategoryUseCase } from './application/delete-category';
export { DeleteCollectionUseCase } from './application/delete-collection';
export {
  PERMISSIONS,
  PRODUCTS_LIMIT,
  SHOWCASE_FEATURE,
  type CatalogDeps,
} from './application/deps';
export {
  toCategoryDto,
  toCollectionDto,
  toMediaDto,
  toMoneyDto,
  toPricingDto,
  toProductDto,
  toSearchHitDto,
  toSnapshotDto,
  toVariantDto,
} from './application/dto';
export { ExportProductsUseCase, toFilter } from './application/export-products';
export { FeatureProductUseCase } from './application/feature-product';
export { ImportProductsUseCase } from './application/import-products';
export {
  chooseSlug,
  toDetails,
  toMediaDrafts,
  toPricing,
  toTax,
  toTaxPatch,
  toVariantDraft,
  toVariantDrafts,
} from './application/mappers';
export { createCatalogModule, type CatalogModule } from './application/module';
export { MoveCategoryUseCase } from './application/move-category';
export { PublishToMarketplaceUseCase } from './application/publish-product';
export { GetCollectionQuery, ListCollectionsQuery } from './application/queries/collections';
export { GetProductQuery } from './application/queries/get-product';
export { GetProductSnapshotsQuery } from './application/queries/get-snapshots';
export { ListCategoriesQuery } from './application/queries/list-categories';
export { ListProductsQuery } from './application/queries/list-products';
export { LookupByBarcodeQuery } from './application/queries/lookup-by-barcode';
export { SearchProductsQuery } from './application/queries/search-products';
export { RestoreProductUseCase } from './application/restore-product';
export { ScheduleCollectionUseCase } from './application/schedule-collection';
export { SetPricingUseCase } from './application/set-pricing';
export { SetVariantsUseCase } from './application/set-variants';
export { UnpublishProductUseCase } from './application/unpublish-product';
export { UpdateCategoryUseCase } from './application/update-category';
export { UpdateCollectionUseCase } from './application/update-collection';
export { UpdateProductUseCase } from './application/update-product';
export { UploadMediaUseCase } from './application/upload-media';
export { parseInput } from './application/validate';

// Contracts
export * from './contracts';

// Infrastructure
export {
  categoryRepositoryContract,
  type CategoryRepositoryFixture,
} from './infrastructure/__contracts__/category-repository.contract';
export {
  collectionRepositoryContract,
  type CollectionRepositoryFixture,
} from './infrastructure/__contracts__/collection-repository.contract';
export {
  productRepositoryContract,
  type ProductRepositoryFixture,
} from './infrastructure/__contracts__/product-repository.contract';
export {
  productSearchContract,
  type ProductSearchFixture,
} from './infrastructure/__contracts__/product-search.contract';
export { spreadsheetCodecContract } from './infrastructure/__contracts__/spreadsheet-codec.contract';
export { CsvSpreadsheetCodec, parseCsv, serializeCsv } from './infrastructure/csv-codec';
export {
  createInMemoryCatalog,
  createSupabaseCatalog,
  type InMemoryCatalog,
  type InMemoryCatalogOptions,
  type SupabaseCatalogOptions,
} from './infrastructure/factories';
export { AcceptAllFileLookup, InMemoryFileLookup } from './infrastructure/file-lookup';
export {
  InMemoryCatalogDatabase,
  InMemoryCategoryRepository,
  InMemoryCollectionRepository,
  InMemoryImporter,
  InMemoryProductRepository,
  InMemoryProductSearch,
  checkProductUnique,
} from './infrastructure/in-memory';
export * from './infrastructure/supabase';
export {
  FakeEntitlementService,
  IMAGE_FILE,
  IMAGE_FILE_2,
  MEMBER_A,
  createCatalogTestKit,
  type CatalogTestKit,
  type ContextOptions,
} from './infrastructure/test-kit';
export {
  SIMILARITY_THRESHOLD,
  SUBSTRING_SCORE,
  trigramSimilarity,
  trigrams,
} from './infrastructure/trigram';
