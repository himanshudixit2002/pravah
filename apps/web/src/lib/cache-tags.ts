/**
 * Cache tag conventions for `'use cache'` data (`cacheTag`) and invalidation (`refreshTags`,
 * `expireTags`). Tags name the entity whose change invalidates the entry, so a write invalidates
 * every page that shows it without knowing which pages those are.
 *
 * | Tag                  | Attach to                                         | Invalidate when            |
 * | -------------------- | ------------------------------------------------- | -------------------------- |
 * | `org:<id>`           | anything derived from one organization            | profile, settings, plan    |
 * | `storefront:<slug>`  | the public storefront and its sections            | storefront edits, publish  |
 * | `product:<id>`       | product detail, cards, collections containing it  | product edits, stock, price|
 * | `campaign:<id>`      | campaign detail, offers lists, winners            | campaign status, rules     |
 * | `plans`              | the public plan catalogue (pricing, upgrades)     | admin plan edits           |
 */
const MAX_TAG_LENGTH = 256;

function tag(kind: string, id: string): string {
  if (!id) throw new RangeError(`cache tag ${kind} needs an id`);
  const value = `${kind}:${id}`;
  if (value.length > MAX_TAG_LENGTH) throw new RangeError(`cache tag too long: ${value}`);
  return value;
}

export const cacheTags = {
  org: (organizationId: string) => tag('org', organizationId),
  storefront: (slug: string) => tag('storefront', slug.toLowerCase()),
  product: (productId: string) => tag('product', productId),
  campaign: (campaignId: string) => tag('campaign', campaignId),
  plans: () => 'plans',
} as const;
