import {
  type AsyncResult,
  type Money,
  type OrganizationId,
  type Page,
  type PageRequest,
  type Result,
  type UnitCode,
  type UserId,
} from '@pravah/kernel';
import { type BulkEditOutcome, type BulkEditPatch } from './bulk-edit';
import { type Category, type CategoryProps } from './category';
import { type Collection } from './collection';
import { type ImportProductGroup, type ImportRowResult } from './import-spec';
import { type MutationMeta, type Product } from './product';
import { type ProductSnapshot } from './product-snapshot';
import {
  type CategoryId,
  type CollectionId,
  type FileId,
  type ImportMode,
  type ProductId,
  type ProductSort,
  type ProductStatus,
  type ProductType,
  type SpreadsheetFormat,
  type VariantId,
} from './types';

export interface ProductFilter {
  /** Defaults to everything but archived. */
  readonly status?: ProductStatus | 'all' | undefined;
  readonly type?: ProductType | undefined;
  /** The category and every descendant. */
  readonly categoryId?: CategoryId | undefined;
  readonly isPublished?: boolean | undefined;
  readonly isFeatured?: boolean | undefined;
  readonly tag?: string | undefined;
  /** Case-insensitive match on name, SKU or barcode. */
  readonly text?: string | undefined;
  readonly collectionId?: CollectionId | undefined;
}

export interface ProductListQuery {
  readonly organizationId: OrganizationId;
  readonly filter: ProductFilter;
  readonly sort: ProductSort;
  readonly page: PageRequest;
}

export interface WriteOptions {
  /** Makes a retried create a no-op that returns the first result. */
  readonly idempotencyKey?: string | undefined;
  readonly correlationId?: string | undefined;
}

export interface ImportOptions extends WriteOptions {
  readonly actorId: UserId | null;
  readonly now: Date;
}

/**
 * Port over products, variants and media. `save` and `setPublished` are units of work: the multi-table
 * write and the events the aggregate collected commit together (SQL function in Supabase, publisher
 * call in memory). Every method is scoped by organization so a wrong id never crosses a tenant.
 */
export interface ProductRepository {
  insert(product: Product, options?: WriteOptions): AsyncResult<Product>;
  /** Optimistic concurrency on `version`; a stale aggregate returns `CommonErrors.Conflict`. */
  save(product: Product, options?: WriteOptions): AsyncResult<Product>;
  /** Persists the publish/feature flags the aggregate already changed and appends their events. */
  setPublished(product: Product, options?: WriteOptions): AsyncResult<Product>;
  findById(organizationId: OrganizationId, id: ProductId): AsyncResult<Product | null>;
  findByIds(organizationId: OrganizationId, ids: readonly ProductId[]): AsyncResult<Product[]>;
  slugExists(
    organizationId: OrganizationId,
    slug: string,
    excludeId?: ProductId,
  ): AsyncResult<boolean>;
  list(query: ProductListQuery): AsyncResult<Page<Product>>;
  /** Live products (not archived); what the `products` plan limit counts. */
  count(organizationId: OrganizationId): AsyncResult<number>;
  snapshots(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<ProductSnapshot[]>;
  /** Preview reports what would happen; commit writes. Groups are matched to products by SKU. */
  importProducts(
    organizationId: OrganizationId,
    groups: readonly ImportProductGroup[],
    mode: ImportMode,
    options: ImportOptions,
  ): AsyncResult<ImportRowResult[]>;
  bulkEdit(
    organizationId: OrganizationId,
    ids: readonly ProductId[],
    patch: BulkEditPatch,
    meta: MutationMeta,
  ): AsyncResult<BulkEditOutcome[]>;
}

export interface CategoryRemoval {
  readonly deletedCategories: number;
  readonly reassignedProducts: number;
}

export interface CategoryRepository {
  insert(category: Category): AsyncResult<Category>;
  save(category: Category): AsyncResult<Category>;
  findById(organizationId: OrganizationId, id: CategoryId): AsyncResult<Category | null>;
  /** Every live category of the organization, ordered by path. Trees are small; callers build them. */
  listAll(organizationId: OrganizationId): AsyncResult<CategoryProps[]>;
  slugExists(
    organizationId: OrganizationId,
    parentId: CategoryId | null,
    slug: string,
    excludeId?: CategoryId,
  ): AsyncResult<boolean>;
  /** Re-paths the subtree atomically; validation (cycles, depth) happens in `planMove` first. */
  move(
    organizationId: OrganizationId,
    id: CategoryId,
    newParentId: CategoryId | null,
  ): AsyncResult<Category>;
  /** Soft-deletes the subtree and reassigns its products to `reassignTo` (or no category). */
  remove(
    organizationId: OrganizationId,
    id: CategoryId,
    reassignTo: CategoryId | null,
  ): AsyncResult<CategoryRemoval>;
}

export interface CollectionListOptions {
  /** Only collections whose window contains this instant. */
  readonly visibleAt?: Date | undefined;
}

export interface CollectionRepository {
  insert(collection: Collection): AsyncResult<Collection>;
  save(collection: Collection): AsyncResult<Collection>;
  findById(organizationId: OrganizationId, id: CollectionId): AsyncResult<Collection | null>;
  list(organizationId: OrganizationId, options?: CollectionListOptions): AsyncResult<Collection[]>;
  slugExists(
    organizationId: OrganizationId,
    slug: string,
    excludeId?: CollectionId,
  ): AsyncResult<boolean>;
}

export interface ProductSearchHit {
  readonly productId: ProductId;
  readonly variantId: VariantId;
  readonly name: string;
  readonly variantName: string | null;
  readonly sku: string | null;
  readonly barcode: string | null;
  readonly unit: UnitCode;
  readonly sellingPrice: Money;
  readonly primaryImageFileId: FileId | null;
  /** 0..1, higher is a better match. */
  readonly score: number;
}

export interface ProductSearchOptions {
  readonly limit: number;
  readonly includeDraft?: boolean | undefined;
}

/** Internal search for POS and dashboards: trigram match on name, SKU and barcode of live products. */
export interface ProductSearch {
  search(
    organizationId: OrganizationId,
    query: string,
    options: ProductSearchOptions,
  ): AsyncResult<ProductSearchHit[]>;
}

/** Exact match on barcode or SKU of an active variant; what the POS scanner calls. */
export interface BarcodeLookup {
  lookup(organizationId: OrganizationId, code: string): AsyncResult<ProductSnapshot | null>;
}

export interface ParsedSheet {
  readonly headers: readonly string[];
  readonly rows: readonly Readonly<Record<string, string>>[];
}

/**
 * Reads and writes tabular files. CSV is implemented now; `xlsx` returns
 * `CatalogErrors.UnsupportedFormat` until an Excel adapter lands. TODO(later-xlsx-codec)
 */
export interface SpreadsheetCodec {
  parse(content: string, format: SpreadsheetFormat): Result<ParsedSheet>;
  serialize(
    headers: readonly string[],
    rows: readonly Readonly<Record<string, string>>[],
    format: SpreadsheetFormat,
  ): Result<string>;
}

/**
 * Lets the catalog check that media file ids exist before attaching them. The files module
 * implements it over its own repository; `AcceptAllFileLookup` is the default when no files
 * module is wired (ids are then trusted, as the brief allows).
 */
export interface FileLookup {
  /** Returns the subset of `fileIds` that exist and may be attached by this organization. */
  existing(
    organizationId: OrganizationId,
    fileIds: readonly FileId[],
  ): AsyncResult<ReadonlySet<string>>;
}
