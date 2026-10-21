import { err, ok, type Result } from '@pravah/kernel';
import { CatalogErrors } from './errors';
import { SLUG_MAX_LENGTH, SLUG_PATTERN } from './types';

/**
 * Turns "Masala Chai (250 g)" into "masala-chai-250-g". Non-ASCII letters are dropped after a best
 * effort NFKD decomposition, so "Café" becomes "cafe"; an empty outcome falls back to "item".
 */
export function slugify(text: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, '');
  return slug.length === 0 ? 'item' : slug;
}

export function isValidSlug(value: string): boolean {
  return value.length <= SLUG_MAX_LENGTH && SLUG_PATTERN.test(value);
}

export function validateSlug(value: string): Result<string> {
  const slug = value.trim();
  return isValidSlug(slug) ? ok(slug) : err(CatalogErrors.InvalidSlug({ slug: value }));
}

/** The n-th candidate when the base slug is taken: "chai", "chai-2", "chai-3", ... */
export function slugCandidate(base: string, attempt: number): string {
  if (attempt <= 1) return base;
  const suffix = `-${attempt}`;
  return `${base.slice(0, SLUG_MAX_LENGTH - suffix.length).replace(/-+$/g, '')}${suffix}`;
}

/** Picks the first candidate not in `taken`; pure so both adapters agree with the SQL helper. */
export function firstFreeSlug(base: string, taken: ReadonlySet<string>, maxAttempts = 50): string {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const candidate = slugCandidate(base, attempt);
    if (!taken.has(candidate)) return candidate;
  }
  return slugCandidate(base, maxAttempts + 1);
}
