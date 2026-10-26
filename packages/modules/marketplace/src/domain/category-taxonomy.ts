/** One node of the platform category taxonomy (category landing pages, directory filters). */
export interface CategoryNode {
  readonly key: string;
  readonly parentKey: string | null;
  readonly name: { readonly en: string; readonly hi: string };
  readonly sortOrder: number;
}

/**
 * The launch taxonomy from ADR-0001. platform-admin owns the editable copy (`platform_categories`);
 * until its adapter is wired, `StaticCategoryTaxonomy` serves this list through the `CategoryTaxonomy`
 * port.
 */
export const LAUNCH_CATEGORIES: readonly CategoryNode[] = [
  { key: 'retail', parentKey: null, name: { en: 'Retail', hi: 'खुदरा' }, sortOrder: 1 },
  { key: 'grocery', parentKey: 'retail', name: { en: 'Grocery', hi: 'किराना' }, sortOrder: 1 },
  { key: 'fashion', parentKey: 'retail', name: { en: 'Fashion', hi: 'फ़ैशन' }, sortOrder: 2 },
  {
    key: 'electronics',
    parentKey: 'retail',
    name: { en: 'Electronics', hi: 'इलेक्ट्रॉनिक्स' },
    sortOrder: 3,
  },
  {
    key: 'pharmacy',
    parentKey: 'retail',
    name: { en: 'Pharmacy', hi: 'दवा की दुकान' },
    sortOrder: 4,
  },
  {
    key: 'food_beverage',
    parentKey: null,
    name: { en: 'Food & beverage', hi: 'खान-पान' },
    sortOrder: 2,
  },
  { key: 'cafe', parentKey: 'food_beverage', name: { en: 'Café', hi: 'कैफ़े' }, sortOrder: 1 },
  {
    key: 'restaurant',
    parentKey: 'food_beverage',
    name: { en: 'Restaurant', hi: 'रेस्टोरेंट' },
    sortOrder: 2,
  },
  { key: 'bakery', parentKey: 'food_beverage', name: { en: 'Bakery', hi: 'बेकरी' }, sortOrder: 3 },
  { key: 'sweets', parentKey: 'food_beverage', name: { en: 'Sweets', hi: 'मिठाई' }, sortOrder: 4 },
  { key: 'services', parentKey: null, name: { en: 'Services', hi: 'सेवाएँ' }, sortOrder: 3 },
  {
    key: 'salon_spa',
    parentKey: 'services',
    name: { en: 'Salon & spa', hi: 'सैलून और स्पा' },
    sortOrder: 1,
  },
  { key: 'repairs', parentKey: 'services', name: { en: 'Repairs', hi: 'मरम्मत' }, sortOrder: 2 },
  { key: 'fitness', parentKey: 'services', name: { en: 'Fitness', hi: 'फ़िटनेस' }, sortOrder: 3 },
  {
    key: 'education',
    parentKey: 'services',
    name: { en: 'Education', hi: 'शिक्षा' },
    sortOrder: 4,
  },
];

export function findCategory(nodes: readonly CategoryNode[], key: string): CategoryNode | null {
  return nodes.find((n) => n.key === key) ?? null;
}

export function childrenOf(nodes: readonly CategoryNode[], key: string | null): CategoryNode[] {
  return nodes
    .filter((n) => n.parentKey === key)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.key.localeCompare(b.key));
}

/** The key and every descendant key: a landing page for `food_beverage` also lists cafés. */
export function expandCategory(nodes: readonly CategoryNode[], key: string): string[] {
  const out = [key];
  // the array iterator also visits keys appended during the walk (breadth first)
  for (const current of out) {
    for (const child of nodes.filter((n) => n.parentKey === current)) {
      if (!out.includes(child.key)) out.push(child.key);
    }
  }
  return out;
}

/** Root first, the node last; breadcrumbs and JSON-LD `BreadcrumbList` read it. */
export function categoryTrail(nodes: readonly CategoryNode[], key: string): CategoryNode[] {
  const trail: CategoryNode[] = [];
  let current = findCategory(nodes, key);
  while (current !== null && !trail.includes(current)) {
    trail.unshift(current);
    current = current.parentKey === null ? null : findCategory(nodes, current.parentKey);
  }
  return trail;
}
