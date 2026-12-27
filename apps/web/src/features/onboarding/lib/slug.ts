import { Slug } from '@pravah/organizations';

/** What the live check says about a slug, in the order the UI explains it. */
export type SlugStatus = 'invalid' | 'reserved' | 'taken' | 'available';

/** "Chai Point & Co." → "chai-point-co" (the organizations module's normaliser). */
export function suggestSlug(displayName: string): string {
  return Slug.normalize(displayName);
}

/** Format and reserved-word rules, before asking the server whether the slug is free. */
export function slugFormatStatus(slug: string): 'invalid' | 'reserved' | null {
  const checked = Slug.create(slug);
  if (checked.ok) return null;
  return checked.error.code === 'ORG_SLUG_RESERVED' ? 'reserved' : 'invalid';
}

/** The message key the profile step shows for a status (`available` shows a tick instead). */
export const SLUG_STATUS_MESSAGE = {
  invalid: 'SLUG_INVALID',
  reserved: 'SLUG_RESERVED',
  taken: 'SLUG_TAKEN',
} as const satisfies Record<Exclude<SlugStatus, 'available'>, string>;
