import 'server-only';
import type { CategoryDto, CollectionDto, ProductDto } from '@pravah/catalog';
import { SHOWCASE_FEATURE } from '@pravah/catalog';
import { asId, hasPermission, ok, type ActorContext } from '@pravah/kernel';
import { cache } from 'react';
import { STANDARD_GST_RATES_BP } from '@pravah/tax';
import type { Container } from '@/server/container';
import { tenantQuery, type TenantScope } from '@/server/query';
import type { CategoryOption } from '../categories/category-tree';
import type { CollectionOption } from '../collections/collection-window';
import { toProductFilter, type ProductListParams } from '../products/list-filters';
import { categoryTrails, toProductRow, type ProductRow } from '../products/product-row';
import { publicUrlsFor } from './media-urls';
import { stockSummariesFor } from './stock';

/** First page size of the product list; more rows stream in as the merchant scrolls. */
export const PRODUCT_PAGE_SIZE = 50;

export interface CatalogPermissions {
  readonly view: boolean;
  readonly manage: boolean;
  readonly publish: boolean;
}

export interface ProductsUsage {
  readonly used: number;
  readonly limit: number | null;
  readonly percentUsed: number | null;
  readonly exhausted: boolean;
}

export function catalogPermissions(ctx: ActorContext): CatalogPermissions {
  return {
    view: hasPermission(ctx, 'product.view'),
    manage: hasPermission(ctx, 'product.manage'),
    publish: hasPermission(ctx, 'product.publish'),
  };
}

/** What the member may do in the catalog (no data read beyond the member's own context). */
export function loadCatalogPermissions(orgSlug: string): Promise<CatalogPermissions> {
  return tenantQuery(orgSlug, ({ ctx }) => Promise.resolve(ok(catalogPermissions(ctx))));
}

export function toCategoryOptions(categories: readonly CategoryDto[]): CategoryOption[] {
  const trails = categoryTrails(categories);
  return categories.map((category) => ({
    id: category.id,
    parentId: category.parentId,
    name: category.name,
    trail: trails.get(category.id) ?? category.name,
    depth: category.depth,
    path: category.path,
    sortOrder: category.sortOrder,
    version: category.version,
  }));
}

export function toCollectionOption(collection: CollectionDto): CollectionOption {
  return {
    id: collection.id,
    name: collection.name,
    slug: collection.slug,
    description: collection.description,
    visibleFrom: collection.visibleFrom,
    visibleUntil: collection.visibleUntil,
    isVisible: collection.isVisible,
    isFeatured: collection.isFeatured,
    productIds: collection.productIds,
    version: collection.version,
  };
}

/** Product rows with thumbnails and stock, for the list and its "load more" pages. */
export async function toProductRows(
  scope: Pick<TenantScope, 'ctx'>,
  container: Container,
  products: readonly ProductDto[],
  categories: readonly CategoryDto[],
): Promise<ProductRow[]> {
  const trails = categoryTrails(categories);
  const variantIds = products.flatMap((product) => {
    const active = product.variants.filter((variant) => variant.isActive);
    const chosen = active.find((variant) => variant.isDefault) ?? active[0];
    return chosen && chosen.trackInventory ? [chosen.id] : [];
  });
  const [urls, stock] = await Promise.all([
    publicUrlsFor(products.map((product) => product.primaryImageFileId)),
    stockSummariesFor(scope.ctx, container, variantIds),
  ]);
  return products.map((product) => {
    const row = toProductRow(product, {
      trails,
      thumbnailUrl:
        product.primaryImageFileId === null ? null : (urls[product.primaryImageFileId] ?? null),
    });
    return row.defaultVariantId === null
      ? row
      : { ...row, stock: stock.get(row.defaultVariantId) ?? null };
  });
}

export interface ProductsPageData {
  readonly rows: ProductRow[];
  readonly nextCursor: string | null;
  readonly categories: CategoryOption[];
  readonly usage: ProductsUsage | null;
  readonly permissions: CatalogPermissions;
  readonly timeZone: string;
}

/** Everything the product list needs, loaded in parallel. */
export function loadProductsPage(
  orgSlug: string,
  params: ProductListParams,
): Promise<ProductsPageData> {
  return tenantQuery(orgSlug, async ({ container, actor, ctx }) => {
    const { catalog, billing, platform } = container;
    const [page, categories, usage] = await Promise.all([
      catalog.listProducts.execute(
        { filter: toProductFilter(params), sort: params.sort, limit: PRODUCT_PAGE_SIZE },
        ctx,
      ),
      catalog.listCategories.execute({}, ctx),
      billing.getUsageSummary.execute({}, ctx),
    ]);
    if (!page.ok) return page;
    if (!categories.ok) return categories;
    if (!usage.ok) {
      platform.logger.warn('usage summary unavailable for the products meter', {
        code: usage.error.code,
      });
    }
    const meter = usage.ok ? usage.value.meters.find((m) => m.key === 'products') : undefined;
    const rows = await toProductRows({ ctx }, container, page.value.items, categories.value);
    return ok({
      rows,
      nextCursor: page.value.nextCursor,
      categories: toCategoryOptions(categories.value),
      usage: meter
        ? {
            used: meter.used,
            limit: meter.limit,
            percentUsed: meter.percentUsed,
            exhausted: meter.exhausted,
          }
        : null,
      permissions: catalogPermissions(ctx),
      timeZone: actor.organization.timezone,
    });
  });
}

export interface ProductEditorData {
  readonly product: ProductDto | null;
  readonly mediaUrls: Record<string, string | null>;
  readonly memberOf: string[];
  readonly categories: CategoryOption[];
  readonly collections: CollectionOption[];
  readonly taxSlabs: number[];
  readonly permissions: CatalogPermissions;
  /** Whether the plan includes featured products and collections. */
  readonly showcase: boolean;
  readonly currency: string;
  readonly timeZone: string;
}

/**
 * The editor for a new product (`productId` null) or an existing one, loaded in parallel. Cached
 * per request, so the page and its metadata share one load.
 */
export const loadProductEditor = cache(
  (orgSlug: string, productId: string | null): Promise<ProductEditorData> =>
    tenantQuery(orgSlug, async ({ container, actor, ctx }) => {
    const { catalog, billing } = container;
    const organizationId = asId<'OrganizationId'>(actor.organization.id);
    const [product, categories, collections, showcase] = await Promise.all([
      productId === null ? Promise.resolve(ok(null)) : catalog.getProduct.execute({ productId }, ctx),
      catalog.listCategories.execute({}, ctx),
      catalog.listCollections.execute({ visibleOnly: false }, ctx),
      billing.entitlements.can(organizationId, SHOWCASE_FEATURE),
    ]);
    if (!product.ok) return product;
    if (!categories.ok) return categories;
    if (!collections.ok) return collections;
    const mediaUrls = product.value
      ? await publicUrlsFor(product.value.media.map((media) => media.fileId))
      : {};
    const id = product.value?.id;
    return ok({
      product: product.value,
      mediaUrls,
      memberOf:
        id === undefined
          ? []
          : collections.value.filter((c) => c.productIds.includes(id)).map((c) => c.id),
      categories: toCategoryOptions(categories.value),
      collections: collections.value.map(toCollectionOption),
      taxSlabs: STANDARD_GST_RATES_BP.map(Number),
      permissions: catalogPermissions(ctx),
      showcase,
      currency: actor.organization.currency,
      timeZone: actor.organization.timezone,
    });
    }),
);

/** How many more products the plan allows (`null` = unlimited), for the new-product page. */
export function loadProductsRemaining(orgSlug: string): Promise<number | null> {
  return tenantQuery(orgSlug, async ({ container, actor }) => {
    const status = await container.billing.entitlements.limit(
      asId<'OrganizationId'>(actor.organization.id),
      'products',
    );
    return ok(status.remaining);
  });
}

export interface CategoriesPageData {
  readonly categories: CategoryOption[];
  readonly permissions: CatalogPermissions;
}

export function loadCategoriesPage(orgSlug: string): Promise<CategoriesPageData> {
  return tenantQuery(orgSlug, async ({ container, ctx }) => {
    const categories = await container.catalog.listCategories.execute({}, ctx);
    if (!categories.ok) return categories;
    return ok({
      categories: toCategoryOptions(categories.value),
      permissions: catalogPermissions(ctx),
    });
  });
}

export interface CollectionsPageData {
  readonly collections: CollectionOption[];
  readonly showcase: boolean;
  readonly permissions: CatalogPermissions;
  readonly timeZone: string;
}

export function loadCollectionsPage(orgSlug: string): Promise<CollectionsPageData> {
  return tenantQuery(orgSlug, async ({ container, actor, ctx }) => {
    const { catalog, billing } = container;
    const [collections, showcase] = await Promise.all([
      catalog.listCollections.execute({ visibleOnly: false }, ctx),
      billing.entitlements.can(asId<'OrganizationId'>(actor.organization.id), SHOWCASE_FEATURE),
    ]);
    if (!collections.ok) return collections;
    return ok({
      collections: collections.value.map(toCollectionOption),
      showcase,
      permissions: catalogPermissions(ctx),
      timeZone: actor.organization.timezone,
    });
  });
}
