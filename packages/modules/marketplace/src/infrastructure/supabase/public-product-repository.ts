import {
  ok,
  type AsyncResult,
  type OrganizationId,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import { type BusinessProduct, type PublicProductRepository } from '../../domain/ports';
import { type PublicProduct } from '../../domain/public-product';
import { type ProductId } from '../../domain/types';
import {
  FUNCTIONS,
  TABLES,
  asMarketplaceClientLike,
  exec,
  many,
  one,
  type MarketplaceClient,
  type MarketplaceClientLike,
} from './client';
import { cursorJson, pageFromKeyed } from './paging';
import {
  BusinessProductRowSchema,
  PRODUCT_COLUMNS,
  ProductPublicRowSchema,
  ProductRowSchema,
  productToRow,
  toPublicProduct,
} from './rows-content';
import { toDirectoryEntry } from './rows-directory';

/**
 * Public product copies. Writes are single-table upserts by the worker (service role: anon and
 * members hold no write grant); public reads go through the anon client and RLS.
 */
export class SupabasePublicProductRepository implements PublicProductRepository {
  private readonly db: MarketplaceClientLike;

  constructor(client: MarketplaceClient) {
    this.db = asMarketplaceClientLike(client);
  }

  upsert(product: PublicProduct): AsyncResult<void> {
    return exec(
      this.db.from(TABLES.products).upsert(productToRow(product), { onConflict: 'product_id' }),
    );
  }

  remove(organizationId: OrganizationId, productId: ProductId): AsyncResult<void> {
    return exec(
      this.db
        .from(TABLES.products)
        .delete()
        .eq('product_id', productId)
        .eq('organization_id', organizationId),
    );
  }

  async find(
    organizationId: OrganizationId,
    productId: ProductId,
  ): AsyncResult<PublicProduct | null> {
    const row = await one(
      this.db
        .from(TABLES.products)
        .select(PRODUCT_COLUMNS)
        .eq('product_id', productId)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      ProductRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toPublicProduct(row.value));
  }

  async findBySlug(businessSlug: string, productSlug: string): AsyncResult<BusinessProduct | null> {
    const row = await one(
      this.db.rpc(FUNCTIONS.productPublic, { p_slug: businessSlug, p_product_slug: productSlug }),
      ProductPublicRowSchema,
    );
    if (!row.ok) return row;
    return ok(
      row.value === null
        ? null
        : {
            business: toDirectoryEntry(row.value.business),
            product: toPublicProduct(row.value.product),
          },
    );
  }

  async listForBusiness(
    organizationId: OrganizationId,
    page: PageRequest,
  ): AsyncResult<Page<PublicProduct>> {
    const rows = await many(
      this.db.rpc(FUNCTIONS.businessProducts, {
        p_org: organizationId,
        p_limit: page.limit + 1,
        p_cursor: cursorJson(page),
      }),
      BusinessProductRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromKeyed(
        rows.value.map((r) => ({
          item: toPublicProduct(r.product),
          n: r.sort_num,
          t: null,
          id: r.product.product_id,
        })),
        page.limit,
      ),
    );
  }

  async listByCategory(
    categoryKeys: readonly string[],
    limit: number,
  ): AsyncResult<PublicProduct[]> {
    if (categoryKeys.length === 0) return ok([]);
    const rows = await many(
      this.db
        .from(TABLES.products)
        .select(PRODUCT_COLUMNS)
        .in('category_key', categoryKeys)
        .order('is_featured', { ascending: false })
        .order('published_at', { ascending: false })
        .order('product_id')
        .limit(limit),
      ProductRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(toPublicProduct));
  }
}
