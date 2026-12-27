import 'server-only';
import { ok, type AsyncResult } from '@pravah/kernel';
import { getPublicContainer } from '@/server/container';
import { type OrganizationSlugLookup } from '@/server/modules/organizations';
import { slugFormatStatus, type SlugStatus } from '../lib/slug';

/**
 * Live slug checks for the profile step: format first (no request for an obviously invalid slug),
 * then the composition root's slug lookup (`org_slug_available`, which can see every tenant's slug
 * while RLS hides their rows).
 */
export async function checkSlug(
  slug: string,
  slugs: OrganizationSlugLookup = getPublicContainer().organizationSlugs,
): AsyncResult<SlugStatus> {
  const format = slugFormatStatus(slug);
  if (format) return ok(format);
  const exists = await slugs.slugExists(slug.trim().toLowerCase());
  if (!exists.ok) return exists;
  return ok(exists.value ? 'taken' : 'available');
}
