import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { toPublicProduct } from '../../domain/public-product';
import { productDocument } from '../../domain/search-document';
import { type ProductId } from '../../domain/types';
import { type MarketplaceDeps } from '../deps';

type Deps = Pick<MarketplaceDeps, 'productSource' | 'products' | 'search' | 'directory' | 'clock'>;

/**
 * Re-reads the product from the catalog and makes the public copy match it: published → upsert the
 * read model and its search document; unpublished, archived or gone → remove both. Reading the
 * current state (instead of trusting the event) makes every delivery idempotent and order free.
 */
export async function syncProduct(
  deps: Deps,
  organizationId: string,
  productId: string,
): AsyncResult<void> {
  const org = asId<'OrganizationId'>(organizationId);
  const id = asId<'ProductId'>(productId);
  const snapshot = await deps.productSource.get(org, id);
  if (!snapshot.ok) return snapshot;
  const previous = await deps.products.find(org, id);
  if (!previous.ok) return previous;
  const product =
    snapshot.value === null
      ? null
      : toPublicProduct(
          snapshot.value,
          { average: previous.value?.ratingAverage ?? 0, count: previous.value?.ratingCount ?? 0 },
          deps.clock.now(),
        );
  if (product === null) return remove(deps, org, id);
  const business = await businessOf(deps, org);
  if (!business.ok) return business;
  const upserted = await deps.products.upsert(product);
  if (!upserted.ok) return upserted;
  return deps.search.index(productDocument(product, business.value, deps.clock.now()));
}

async function remove(deps: Deps, org: OrganizationId, id: ProductId): AsyncResult<void> {
  const removed = await deps.products.remove(org, id);
  if (!removed.ok) return removed;
  return deps.search.remove('product', id);
}

/** The listing the document takes its location from; created on first sight. */
async function businessOf(deps: Deps, org: OrganizationId) {
  const found = await deps.directory.findById(org);
  if (!found.ok || found.value !== null) return found;
  return deps.directory.refresh(org);
}

export function productPublishedHandler(deps: Deps): EventHandler<'ProductPublished'> {
  return defineHandler({
    name: 'marketplace.productPublished',
    event: 'ProductPublished',
    handle: (event) => syncProduct(deps, event.payload.organizationId, event.payload.productId),
  });
}

export function productUnpublishedHandler(deps: Deps): EventHandler<'ProductUnpublished'> {
  return defineHandler({
    name: 'marketplace.productUnpublished',
    event: 'ProductUnpublished',
    handle: (event) => syncProduct(deps, event.payload.organizationId, event.payload.productId),
  });
}

/** Edits of a published product refresh its copy; edits of unpublished ones find nothing to keep. */
export function productUpdatedHandler(deps: Deps): EventHandler<'ProductUpdated'> {
  return defineHandler({
    name: 'marketplace.productUpdated',
    event: 'ProductUpdated',
    handle: (event) => syncProduct(deps, event.payload.organizationId, event.payload.productId),
  });
}
