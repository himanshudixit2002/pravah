import { err, ok, type DomainError, type OrganizationId, type Result } from '@pravah/kernel';
import { type DirectoryEntry } from '../../domain/directory-entry';
import { MarketplaceErrors } from '../../domain/errors';
import { type DirectoryReadModel } from '../../domain/ports';

/** A listed business by slug, or `MARKETPLACE_BUSINESS_NOT_FOUND`. */
export async function listedBusiness(
  directory: DirectoryReadModel,
  slug: string,
): Promise<Result<DirectoryEntry, DomainError>> {
  const found = await directory.findBySlug(slug);
  if (!found.ok) return found;
  return found.value === null ? err(MarketplaceErrors.BusinessNotFound({ slug })) : ok(found.value);
}

/** Directory entries of the organizations rows point at, keyed by id (one round trip). */
export async function businessesById(
  directory: DirectoryReadModel,
  ids: readonly OrganizationId[],
): Promise<Result<ReadonlyMap<string, DirectoryEntry>, DomainError>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return ok(new Map());
  const found = await directory.findByIds(unique);
  if (!found.ok) return found;
  return ok(new Map(found.value.map((e) => [e.organizationId, e])));
}
