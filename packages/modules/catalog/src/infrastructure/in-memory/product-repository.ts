import { type EventPublisher } from '@pravah/events';
import {
  CommonErrors,
  decodeCursor,
  encodeCursor,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type IdGenerator,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { InMemoryImporter } from './importer';
import { type InMemoryCatalogDatabase } from './database';
import { checkProductUnique } from './uniqueness';
import { applyBulkEdit, type BulkEditOutcome, type BulkEditPatch } from '../../domain/bulk-edit';
import { categoryNamePath, isDescendantPath } from '../../domain/category';
import { CatalogErrors } from '../../domain/errors';
import { type ImportProductGroup, type ImportRowResult } from '../../domain/import-spec';
import {
  type ImportOptions,
  type ProductListQuery,
  type ProductRepository,
  type WriteOptions,
} from '../../domain/ports';
import { Product, type MutationMeta, type ProductProps } from '../../domain/product';
import { type ProductSnapshot } from '../../domain/product-snapshot';
import { type ImportMode, type ProductId, type VariantId } from '../../domain/types';

interface Cursor {
  readonly key: string;
  readonly id: string;
}

const noopPublisher: EventPublisher = { publish: () => Promise.resolve() };

/**
 * Map-backed `ProductRepository` with the same rules as the SQL: unique slug, SKU and barcode per
 * organization, version bumps on every write, events published with the write (ADR-0051).
 */
export class InMemoryProductRepository implements ProductRepository {
  constructor(
    private readonly db: InMemoryCatalogDatabase,
    private readonly ids: IdGenerator,
    private readonly publisher: EventPublisher = noopPublisher,
  ) {}

  async insert(product: Product, options: WriteOptions = {}): AsyncResult<Product> {
    const props = product.snapshot();
    const idempotencyKey =
      options.idempotencyKey === undefined
        ? null
        : `${props.organizationId}:${options.idempotencyKey}`;
    if (idempotencyKey !== null) {
      const existing = this.db.idempotency.get(idempotencyKey);
      const stored = existing === undefined ? undefined : this.db.products.get(existing);
      if (stored !== undefined) return ok(Product.rehydrate(stored));
    }
    if (this.db.products.has(props.id)) return err(CommonErrors.Conflict({ id: props.id }));
    const unique = checkProductUnique(this.db, props);
    if (!unique.ok) return unique;
    this.db.products.set(props.id, props);
    if (idempotencyKey !== null) this.db.idempotency.set(idempotencyKey, props.id);
    await this.publisher.publish(product.pullEvents());
    return ok(Product.rehydrate(props));
  }

  async save(product: Product, _options: WriteOptions = {}): AsyncResult<Product> {
    const props = product.snapshot();
    const existing = this.db.products.get(props.id);
    if (existing?.organizationId !== props.organizationId) {
      return err(CatalogErrors.ProductNotFound({ productId: props.id }));
    }
    if (existing.version !== props.version) {
      return err(
        CommonErrors.Conflict({ id: props.id, expected: props.version, actual: existing.version }),
      );
    }
    const unique = checkProductUnique(this.db, props);
    if (!unique.ok) return unique;
    const stored: ProductProps = { ...props, version: existing.version + 1 };
    this.db.products.set(props.id, stored);
    product.replaceProps(stored);
    await this.publisher.publish(product.pullEvents());
    return ok(Product.rehydrate(stored));
  }

  setPublished(product: Product, options: WriteOptions = {}): AsyncResult<Product> {
    return this.save(product, options);
  }

  findById(organizationId: OrganizationId, id: ProductId): AsyncResult<Product | null> {
    const props = this.db.products.get(id);
    return Promise.resolve(
      ok(props?.organizationId !== organizationId ? null : Product.rehydrate(props)),
    );
  }

  findByIds(organizationId: OrganizationId, ids: readonly ProductId[]): AsyncResult<Product[]> {
    const found: Product[] = [];
    for (const id of ids) {
      const props = this.db.products.get(id);
      if (props?.organizationId === organizationId && props.deletedAt === null) {
        found.push(Product.rehydrate(props));
      }
    }
    return Promise.resolve(ok(found));
  }

  slugExists(
    organizationId: OrganizationId,
    slug: string,
    excludeId?: ProductId,
  ): AsyncResult<boolean> {
    return Promise.resolve(
      ok(this.db.productsOf(organizationId).some((p) => p.slug === slug && p.id !== excludeId)),
    );
  }

  list(query: ProductListQuery): AsyncResult<Page<Product>> {
    const cursor = query.page.cursor === undefined ? null : decodeCursor<Cursor>(query.page.cursor);
    if (query.page.cursor !== undefined && cursor === null) {
      return Promise.resolve(err(CommonErrors.ValidationFailed({ field: 'cursor' })));
    }
    const subtree = this.categorySubtree(query);
    const collection =
      query.filter.collectionId === undefined
        ? null
        : this.db.collections.get(query.filter.collectionId);
    const inCollection =
      collection === null || collection === undefined
        ? null
        : new Set<string>(collection.productIds);
    const text = query.filter.text?.trim().toLowerCase();
    const status = query.filter.status ?? 'live';
    const rows = this.db
      .productsOf(query.organizationId)
      .filter((p) =>
        status === 'all' ? true : status === 'live' ? p.status !== 'archived' : p.status === status,
      )
      .filter((p) => query.filter.type === undefined || p.type === query.filter.type)
      .filter((p) => subtree === null || (p.categoryId !== null && subtree.has(p.categoryId)))
      .filter(
        (p) => query.filter.isPublished === undefined || p.isPublished === query.filter.isPublished,
      )
      .filter(
        (p) => query.filter.isFeatured === undefined || p.isFeatured === query.filter.isFeatured,
      )
      .filter(
        (p) => query.filter.tag === undefined || p.tags.includes(query.filter.tag.toLowerCase()),
      )
      .filter((p) => inCollection === null || inCollection.has(p.id))
      .filter((p) => text === undefined || matchesText(p, text))
      .map((p) => ({ props: p, key: sortKey(p, query.sort) }))
      .sort((a, b) => compareKeys(a, b, query.sort))
      .filter((row) => cursor === null || isAfterCursor(row, cursor, query.sort))
      .slice(0, query.page.limit + 1)
      .map((row) => row.props);
    const page = pageFromRows(rows, query.page.limit, (p) =>
      encodeCursor({ key: sortKey(p, query.sort), id: p.id }),
    );
    return Promise.resolve(
      ok({ items: page.items.map((p) => Product.rehydrate(p)), nextCursor: page.nextCursor }),
    );
  }

  count(organizationId: OrganizationId): AsyncResult<number> {
    return Promise.resolve(
      ok(this.db.productsOf(organizationId).filter((p) => p.deletedAt === null).length),
    );
  }

  snapshots(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<ProductSnapshot[]> {
    const byId = new Map(this.db.categoriesOf(organizationId).map((c) => [c.id as string, c]));
    const wanted = new Set<string>(variantIds);
    const out: ProductSnapshot[] = [];
    for (const props of this.db.productsOf(organizationId)) {
      if (props.deletedAt !== null) continue;
      const product = Product.rehydrate(props);
      for (const variant of props.variants) {
        if (!wanted.has(variant.id) || !variant.isActive) continue;
        const snapshot = product.snapshotFor(variant.id, categoryNamePath(props.categoryId, byId));
        if (snapshot.ok) out.push(snapshot.value);
      }
    }
    return Promise.resolve(ok(out));
  }

  importProducts(
    organizationId: OrganizationId,
    groups: readonly ImportProductGroup[],
    mode: ImportMode,
    options: ImportOptions,
  ): AsyncResult<ImportRowResult[]> {
    const importer = new InMemoryImporter(this.db, this.ids, this.publisher);
    return importer.run(organizationId, groups, mode, options);
  }

  async bulkEdit(
    organizationId: OrganizationId,
    ids: readonly ProductId[],
    patch: BulkEditPatch,
    meta: MutationMeta,
  ): AsyncResult<BulkEditOutcome[]> {
    const outcomes: BulkEditOutcome[] = [];
    for (const id of ids) {
      const props = this.db.products.get(id);
      if (props?.organizationId !== organizationId) {
        outcomes.push({
          productId: id,
          status: 'skipped',
          reason: CatalogErrors.ProductNotFound.code,
        });
        continue;
      }
      const product = Product.rehydrate(props);
      const applied = applyBulkEdit(product, patch, meta);
      if (!applied.ok) {
        outcomes.push({ productId: id, status: 'skipped', reason: applied.error.code });
        continue;
      }
      if (applied.value.length === 0) {
        outcomes.push({ productId: id, status: 'skipped', reason: 'NO_CHANGE' });
        continue;
      }
      const unique = checkProductUnique(this.db, product.snapshot());
      if (!unique.ok) {
        outcomes.push({ productId: id, status: 'skipped', reason: unique.error.code });
        continue;
      }
      const stored: ProductProps = { ...product.snapshot(), version: props.version + 1 };
      this.db.products.set(id, stored);
      await this.publisher.publish(product.pullEvents());
      outcomes.push({ productId: id, status: 'updated', reason: null });
    }
    return ok(outcomes);
  }

  private categorySubtree(query: ProductListQuery): Set<string> | null {
    if (query.filter.categoryId === undefined) return null;
    const root = this.db.categories.get(query.filter.categoryId);
    if (root === undefined) return new Set();
    return new Set(
      this.db
        .categoriesOf(query.organizationId)
        .filter((c) => c.id === root.id || isDescendantPath(c.path, root.path))
        .map((c) => c.id as string),
    );
  }
}

function matchesText(p: ProductProps, text: string): boolean {
  if (p.name.toLowerCase().includes(text)) return true;
  return p.variants.some(
    (v) =>
      v.isActive &&
      (v.sku?.toLowerCase().includes(text) === true ||
        v.barcode?.toLowerCase().includes(text) === true),
  );
}

function sortKey(p: ProductProps, sort: ProductListQuery['sort']): string {
  switch (sort) {
    case 'newest':
      return p.createdAt.toISOString();
    case 'updated':
      return p.updatedAt.toISOString();
    case 'name':
      return p.name.toLowerCase();
  }
}

function compareKeys(
  a: { key: string; props: ProductProps },
  b: { key: string; props: ProductProps },
  sort: ProductListQuery['sort'],
): number {
  const direction = sort === 'name' ? 1 : -1;
  if (a.key !== b.key) return a.key < b.key ? -direction : direction;
  return a.props.id < b.props.id ? -direction : a.props.id > b.props.id ? direction : 0;
}

function isAfterCursor(
  row: { key: string; props: ProductProps },
  cursor: Cursor,
  sort: ProductListQuery['sort'],
): boolean {
  return compareKeys(row, { key: cursor.key, props: { id: cursor.id } as ProductProps }, sort) > 0;
}
