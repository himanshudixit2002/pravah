import { ProductUpdated } from '@pravah/events';
import {
  CommonErrors,
  decodeCursor,
  encodeCursor,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import {
  asCatalogClientLike,
  exactlyOne,
  many,
  mapSupabaseError,
  one,
  parseRow,
  run,
  type CatalogClient,
  type CatalogClientLike,
} from './client';
import {
  BulkOutcomeRowSchema,
  CountRowSchema,
  ImportResultRowSchema,
  PRODUCT_SELECT,
  ProductRowSchema,
  SnapshotRowSchema,
  bulkPatchToJson,
  filterToJson,
  importGroupsToJson,
  productToJson,
  rowToProduct,
  rowToSnapshot,
} from './rows';
import { type BulkEditOutcome, type BulkEditPatch } from '../../domain/bulk-edit';
import { CatalogErrors } from '../../domain/errors';
import { type ImportProductGroup, type ImportRowResult } from '../../domain/import-spec';
import {
  type ImportOptions,
  type ProductListQuery,
  type ProductRepository,
  type WriteOptions,
} from '../../domain/ports';
import { type MutationMeta, type Product } from '../../domain/product';
import { type ProductSnapshot } from '../../domain/product-snapshot';
import { type ImportMode, type ProductId, type VariantId } from '../../domain/types';

export const PRODUCTS_TABLE = 'products';
export const RPC_SAVE_PRODUCT = 'catalog_save_product';
export const RPC_SET_PUBLISHED = 'catalog_set_published';
export const RPC_LIST_PRODUCTS = 'catalog_list_products';
export const RPC_COUNT_PRODUCTS = 'catalog_count_products';
export const RPC_SNAPSHOTS = 'catalog_snapshots';
export const RPC_IMPORT = 'catalog_import';
export const RPC_BULK_EDIT = 'catalog_bulk_edit';

interface Cursor {
  readonly key: string;
  readonly id: string;
}

/**
 * `ProductRepository` over PostgREST and the catalog SQL functions. Every multi-table write
 * (product + variants + media, publish flags, import, bulk edit) is one `rpc` call so the rows and
 * the outbox events commit together; the in-process events the aggregate collected are dropped.
 */
export class SupabaseProductRepository implements ProductRepository {
  private readonly client: CatalogClientLike;

  constructor(client: CatalogClient) {
    this.client = asCatalogClientLike(client);
  }

  insert(product: Product, options: WriteOptions = {}): AsyncResult<Product> {
    return this.persist(product, null, options);
  }

  save(product: Product, options: WriteOptions = {}): AsyncResult<Product> {
    return this.persist(product, product.version, options);
  }

  async setPublished(product: Product, options: WriteOptions = {}): AsyncResult<Product> {
    const p = product.snapshot();
    product.pullEvents();
    const row = await exactlyOne(
      this.client.rpc(RPC_SET_PUBLISHED, {
        p_product_id: p.id,
        p_published: p.isPublished,
        p_featured: p.isFeatured,
        p_correlation_id: options.correlationId ?? null,
      }),
      ProductRowSchema,
      () => CatalogErrors.ProductNotFound({ productId: p.id }),
    );
    if (!row.ok) return row;
    const saved = rowToProduct(row.value);
    product.replaceProps(saved.snapshot());
    return ok(saved);
  }

  async findById(organizationId: OrganizationId, id: ProductId): AsyncResult<Product | null> {
    const row = await one(
      this.client
        .from(PRODUCTS_TABLE)
        .select(PRODUCT_SELECT)
        .eq('organization_id', organizationId)
        .eq('id', id)
        .maybeSingle(),
      ProductRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : rowToProduct(row.value));
  }

  async findByIds(
    organizationId: OrganizationId,
    ids: readonly ProductId[],
  ): AsyncResult<Product[]> {
    if (ids.length === 0) return ok([]);
    const rows = await many(
      this.client
        .from(PRODUCTS_TABLE)
        .select(PRODUCT_SELECT)
        .eq('organization_id', organizationId)
        .in('id', [...ids])
        .is('deleted_at', null),
      ProductRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(rowToProduct));
  }

  async slugExists(
    organizationId: OrganizationId,
    slug: string,
    excludeId?: ProductId,
  ): AsyncResult<boolean> {
    let query = this.client
      .from(PRODUCTS_TABLE)
      .select('id')
      .eq('organization_id', organizationId)
      .eq('slug', slug);
    if (excludeId !== undefined) query = query.neq('id', excludeId);
    const { data, error } = await run(query.limit(1));
    if (error) return err(mapSupabaseError(error));
    return ok(Array.isArray(data) && data.length > 0);
  }

  async list(query: ProductListQuery): AsyncResult<Page<Product>> {
    const cursor = query.page.cursor === undefined ? null : decodeCursor<Cursor>(query.page.cursor);
    if (query.page.cursor !== undefined && cursor === null) {
      return err(CommonErrors.ValidationFailed({ field: 'cursor' }));
    }
    const rows = await many(
      this.client.rpc(RPC_LIST_PRODUCTS, {
        p_org: query.organizationId,
        p_filter: filterToJson(query.filter),
        p_sort: query.sort,
        p_limit: query.page.limit + 1,
        p_cursor: cursor,
      }),
      ProductRowSchema,
    );
    if (!rows.ok) return rows;
    const products = rows.value.map(rowToProduct);
    return ok(
      pageFromRows(products, query.page.limit, (product) => {
        const p = product.snapshot();
        // the raw name: catalog_list_products lowers it with the same lower() it sorts by, so a
        // JavaScript/Postgres case-mapping difference can never skip or repeat a row
        const key =
          query.sort === 'name'
            ? p.name
            : query.sort === 'updated'
              ? p.updatedAt.toISOString()
              : p.createdAt.toISOString();
        return encodeCursor({ key, id: p.id });
      }),
    );
  }

  async count(organizationId: OrganizationId): AsyncResult<number> {
    const { data, error } = await run(
      this.client.rpc(RPC_COUNT_PRODUCTS, { p_org: organizationId }),
    );
    if (error) return err(mapSupabaseError(error));
    return parseRow(CountRowSchema, data);
  }

  async snapshots(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<ProductSnapshot[]> {
    if (variantIds.length === 0) return ok([]);
    const rows = await many(
      this.client.rpc(RPC_SNAPSHOTS, { p_org: organizationId, p_variant_ids: [...variantIds] }),
      SnapshotRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(rowToSnapshot));
  }

  async importProducts(
    organizationId: OrganizationId,
    groups: readonly ImportProductGroup[],
    mode: ImportMode,
    options: ImportOptions,
  ): AsyncResult<ImportRowResult[]> {
    const rows = await many(
      this.client.rpc(RPC_IMPORT, {
        p_org: organizationId,
        p_rows: importGroupsToJson(groups),
        p_mode: mode,
        p_correlation_id: options.correlationId ?? null,
      }),
      ImportResultRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      rows.value.map((r) => ({
        rowNumber: r.rowNumber,
        sku: r.sku,
        action: r.action,
        productId: r.productId === null ? null : (r.productId as ProductId),
        variantId: r.variantId === null ? null : (r.variantId as VariantId),
        issues: r.issues,
      })),
    );
  }

  async bulkEdit(
    organizationId: OrganizationId,
    ids: readonly ProductId[],
    patch: BulkEditPatch,
    meta: MutationMeta,
  ): AsyncResult<BulkEditOutcome[]> {
    const rows = await many(
      this.client.rpc(RPC_BULK_EDIT, {
        p_org: organizationId,
        p_ids: [...ids],
        p_patch: bulkPatchToJson(patch),
        p_correlation_id: meta.correlationId,
      }),
      BulkOutcomeRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      rows.value.map((r) => ({
        productId: r.productId as ProductId,
        status: r.status,
        reason: r.reason,
      })),
    );
  }

  /** Insert (`expectedVersion` null) or update through `catalog_save_product`. */
  private async persist(
    product: Product,
    expectedVersion: number | null,
    options: WriteOptions,
  ): AsyncResult<Product> {
    const p = product.snapshot();
    const changedFields = [
      ...new Set(
        product
          .pullEvents()
          .flatMap((e) => (ProductUpdated.matches(e) ? e.payload.changedFields : [])),
      ),
    ];
    const row = await exactlyOne(
      this.client.rpc(RPC_SAVE_PRODUCT, {
        p_product: productToJson(product),
        p_expected_version: expectedVersion,
        p_changed_fields: changedFields,
        p_correlation_id: options.correlationId ?? null,
        p_idempotency_key: options.idempotencyKey ?? null,
      }),
      ProductRowSchema,
      () => CatalogErrors.ProductNotFound({ productId: p.id }),
    );
    if (!row.ok) return row;
    const saved = rowToProduct(row.value);
    product.replaceProps(saved.snapshot());
    return ok(saved);
  }
}
