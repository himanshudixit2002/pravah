import {
  CommonErrors,
  asId,
  err,
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
  type IdGenerator,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type CatalogDeps } from './deps';
import { type Category } from '../domain/category';
import { type Collection } from '../domain/collection';
import { CatalogErrors } from '../domain/errors';
import { type MutationMeta, type Product } from '../domain/product';

/** Permission first, then tenant: the order every use case follows. */
export function requireMember(ctx: ActorContext, permission: string): Result<OrganizationId> {
  const allowed = requirePermission(ctx, permission);
  if (!allowed.ok) return allowed;
  return requireOrganization(ctx);
}

/** The metadata every aggregate mutation records; event ids come from the injected generator. */
export function mutationMeta(ctx: ActorContext, ids: IdGenerator): MutationMeta {
  return {
    now: ctx.clock.now(),
    actorId: ctx.actorId,
    correlationId: ctx.correlationId,
    nextEventId: () => ids.next(),
  };
}

/** Optimistic concurrency, checked before the write so a stale form fails fast. */
export function requireVersion(
  record: { readonly id: string; readonly version: number },
  expected: number | undefined,
): Result<void> {
  if (expected !== undefined && record.version !== expected) {
    return err(CommonErrors.Conflict({ id: record.id, expected, actual: record.version }));
  }
  return ok();
}

export async function loadProduct(
  deps: Pick<CatalogDeps, 'products'>,
  organizationId: OrganizationId,
  productId: string,
): AsyncResult<Product> {
  const found = await deps.products.findById(organizationId, asId(productId));
  if (!found.ok) return found;
  if (found.value === null) return err(CatalogErrors.ProductNotFound({ productId }));
  return ok(found.value);
}

export async function loadCategory(
  deps: Pick<CatalogDeps, 'categories'>,
  organizationId: OrganizationId,
  categoryId: string,
): AsyncResult<Category> {
  const found = await deps.categories.findById(organizationId, asId(categoryId));
  if (!found.ok) return found;
  if (found.value === null) return err(CatalogErrors.CategoryNotFound({ categoryId }));
  return ok(found.value);
}

export async function loadCollection(
  deps: Pick<CatalogDeps, 'collections'>,
  organizationId: OrganizationId,
  collectionId: string,
): AsyncResult<Collection> {
  const found = await deps.collections.findById(organizationId, asId(collectionId));
  if (!found.ok) return found;
  if (found.value === null) return err(CatalogErrors.CollectionNotFound({ collectionId }));
  return ok(found.value);
}

/** Every id must name a live product of the organization. */
export async function requireProductsExist(
  deps: Pick<CatalogDeps, 'products'>,
  organizationId: OrganizationId,
  productIds: readonly string[],
): AsyncResult<void> {
  if (productIds.length === 0) return ok();
  const found = await deps.products.findByIds(
    organizationId,
    productIds.map((id) => asId(id)),
  );
  if (!found.ok) return found;
  const known = new Set(found.value.map((p) => p.id as string));
  const missing = productIds.filter((id) => !known.has(id));
  return missing.length === 0 ? ok() : err(CatalogErrors.ProductNotFound({ productIds: missing }));
}
