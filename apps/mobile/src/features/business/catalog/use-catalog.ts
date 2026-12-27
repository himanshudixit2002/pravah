import { type ProductSearchHitDto, type ProductSnapshotDto } from '@pravah/catalog';
import { CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { unwrapAsync } from '@/lib/errors';
import { businessKeys } from '../data/query-keys';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';

/** Searches start at two characters: one letter matches half the catalog. */
export const MIN_SEARCH_LENGTH = 2;

/**
 * Live product search for the counter (catalog `SearchProducts`: trigram match on name, SKU and
 * barcode of active products). Cached per query so retyping is instant.
 */
export function useProductSearch(query: string) {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { catalog } = useBusinessServices();
  const trimmed = query.trim();
  return useQuery({
    queryKey: businessKeys.catalog.search(userId, organizationId, trimmed),
    queryFn: () =>
      unwrapAsync(catalog.searchProducts.execute({ query: trimmed, limit: 20 }, actorContext())),
    enabled: trimmed.length >= MIN_SEARCH_LENGTH,
    staleTime: 60_000,
  });
}

export interface CatalogLookups {
  /** The frozen price and tax facts of a search hit, as a bill line needs them. */
  readonly snapshotOf: (hit: ProductSearchHitDto) => Promise<Result<ProductSnapshotDto>>;
  /** Exact barcode or SKU match; `null` when no active variant carries the code. */
  readonly byBarcode: (code: string) => Promise<Result<ProductSnapshotDto | null>>;
}

export function useCatalogLookups(): CatalogLookups {
  const { actorContext } = useBusinessSession();
  const { catalog } = useBusinessServices();
  const snapshotOf = useCallback(
    async (hit: ProductSearchHitDto): Promise<Result<ProductSnapshotDto>> => {
      const found = await catalog.getSnapshots.execute(
        { variantIds: [hit.variantId] },
        actorContext(),
      );
      if (!found.ok) return found;
      const snapshot = found.value[0];
      return snapshot === undefined
        ? err(CommonErrors.NotFound({ variantId: hit.variantId }))
        : ok(snapshot);
    },
    [actorContext, catalog],
  );
  const byBarcode = useCallback(
    (code: string) => catalog.lookupByBarcode.execute({ code }, actorContext()),
    [actorContext, catalog],
  );
  return { snapshotOf, byBarcode };
}
