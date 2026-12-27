/**
 * The launch business taxonomy (ADR-0001, SPEC "Role and product overview"): three business types,
 * each with its sub-categories. The keys are the marketplace's platform category keys, so a new
 * business shows up under the right category pages. Labels live in `onboarding.business.*`.
 */
export const BUSINESS_TYPES = ['retail', 'food_beverage', 'services'] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const CATEGORIES_BY_TYPE = {
  retail: ['grocery', 'fashion', 'electronics', 'pharmacy'],
  food_beverage: ['cafe', 'restaurant', 'bakery', 'sweets'],
  services: ['salon_spa', 'repairs', 'fitness', 'education'],
} as const satisfies Record<BusinessType, readonly string[]>;

export type CategoryKey = (typeof CATEGORIES_BY_TYPE)[BusinessType][number];

/** A focused storefront: up to three categories (the organization allows ten). */
export const MAX_CATEGORIES = 3;

export function isBusinessType(value: unknown): value is BusinessType {
  return typeof value === 'string' && (BUSINESS_TYPES as readonly string[]).includes(value);
}

export function categoriesOf(type: BusinessType): readonly CategoryKey[] {
  return CATEGORIES_BY_TYPE[type];
}

export function isCategoryOf(type: BusinessType, key: string): key is CategoryKey {
  return (CATEGORIES_BY_TYPE[type] as readonly string[]).includes(key);
}

/** Keeps only categories that belong to the type (switching type drops the others). */
export function categoriesForType(type: BusinessType, keys: readonly string[]): CategoryKey[] {
  return keys.filter((key): key is CategoryKey => isCategoryOf(type, key));
}
