import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import {
  asCatalogClientLike,
  many,
  one,
  type CatalogClient,
  type CatalogClientLike,
} from './client';
import { SearchHitRowSchema, SnapshotRowSchema, rowToSearchHit, rowToSnapshot } from './rows';
import {
  type BarcodeLookup,
  type ProductSearch,
  type ProductSearchHit,
  type ProductSearchOptions,
} from '../../domain/ports';
import { type ProductSnapshot } from '../../domain/product-snapshot';

export const RPC_SEARCH = 'catalog_search';
export const RPC_LOOKUP_BARCODE = 'catalog_lookup_barcode';

/** Trigram search and barcode lookup through security-invoker SQL functions (RLS applies). */
export class SupabaseProductSearch implements ProductSearch, BarcodeLookup {
  private readonly client: CatalogClientLike;

  constructor(client: CatalogClient) {
    this.client = asCatalogClientLike(client);
  }

  async search(
    organizationId: OrganizationId,
    query: string,
    options: ProductSearchOptions,
  ): AsyncResult<ProductSearchHit[]> {
    const trimmed = query.trim();
    if (trimmed.length === 0) return ok([]);
    const rows = await many(
      this.client.rpc(RPC_SEARCH, {
        p_org: organizationId,
        p_query: trimmed,
        p_limit: options.limit,
        p_include_draft: options.includeDraft ?? false,
      }),
      SearchHitRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(rowToSearchHit));
  }

  async lookup(organizationId: OrganizationId, code: string): AsyncResult<ProductSnapshot | null> {
    const trimmed = code.trim();
    if (trimmed.length === 0) return ok(null);
    const row = await one(
      this.client.rpc(RPC_LOOKUP_BARCODE, { p_org: organizationId, p_code: trimmed }),
      SnapshotRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : rowToSnapshot(row.value));
  }
}
