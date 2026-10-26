import { type PlatformCategory } from './category';

interface Seed {
  readonly key: string;
  readonly nameEn: string;
  readonly nameHi: string;
  readonly icon: string;
  readonly children?: readonly Omit<Seed, 'children'>[];
}

/**
 * The launch categories decided in ADR-0001. The migration seeds exactly these rows (same keys,
 * names, icons and order); the in-memory adapters start from this list.
 */
const LAUNCH_SEEDS: readonly Seed[] = [
  {
    key: 'retail',
    nameEn: 'Retail',
    nameHi: 'खुदरा',
    icon: 'shopping-bag',
    children: [
      { key: 'grocery', nameEn: 'Grocery', nameHi: 'किराना', icon: 'shopping-basket' },
      { key: 'fashion', nameEn: 'Fashion', nameHi: 'फ़ैशन', icon: 'shirt' },
      { key: 'electronics', nameEn: 'Electronics', nameHi: 'इलेक्ट्रॉनिक्स', icon: 'smartphone' },
      { key: 'pharmacy', nameEn: 'Pharmacy', nameHi: 'दवा की दुकान', icon: 'pill' },
    ],
  },
  {
    key: 'food_beverage',
    nameEn: 'Food and beverage',
    nameHi: 'खान-पान',
    icon: 'utensils',
    children: [
      { key: 'cafe', nameEn: 'Café', nameHi: 'कैफ़े', icon: 'coffee' },
      { key: 'restaurant', nameEn: 'Restaurant', nameHi: 'रेस्टोरेंट', icon: 'chef-hat' },
      { key: 'bakery', nameEn: 'Bakery', nameHi: 'बेकरी', icon: 'croissant' },
      { key: 'sweets', nameEn: 'Sweets', nameHi: 'मिठाई', icon: 'candy' },
    ],
  },
  {
    key: 'services',
    nameEn: 'Services',
    nameHi: 'सेवाएँ',
    icon: 'briefcase',
    children: [
      { key: 'salon_spa', nameEn: 'Salon and spa', nameHi: 'सैलून और स्पा', icon: 'scissors' },
      { key: 'repairs', nameEn: 'Repairs', nameHi: 'मरम्मत', icon: 'wrench' },
      { key: 'fitness', nameEn: 'Fitness', nameHi: 'फ़िटनेस', icon: 'dumbbell' },
      { key: 'education', nameEn: 'Education', nameHi: 'शिक्षा', icon: 'graduation-cap' },
    ],
  },
];

function toCategory(seed: Seed, parentKey: string | null, sortOrder: number): PlatformCategory {
  return {
    key: seed.key,
    parentKey,
    nameEn: seed.nameEn,
    nameHi: seed.nameHi,
    icon: seed.icon,
    sortOrder,
    isActive: true,
    version: 1,
  };
}

export const LAUNCH_TAXONOMY: readonly PlatformCategory[] = LAUNCH_SEEDS.flatMap((root, index) => [
  toCategory(root, null, index),
  ...(root.children ?? []).map((child, childIndex) => toCategory(child, root.key, childIndex)),
]);
