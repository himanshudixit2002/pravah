import { describe, expect, it } from 'vitest';
import {
  CATEGORY_MAX_DEPTH,
  buildCategoryTree,
  flattenCategoryKeys,
  planReorder,
  validateCategoryDraft,
  type CategoryDraft,
  type PlatformCategory,
} from './category';
import { LAUNCH_TAXONOMY } from './launch-taxonomy';

function draft(overrides: Partial<CategoryDraft> = {}): CategoryDraft {
  return {
    key: 'books',
    parentKey: 'retail',
    nameEn: 'Books',
    nameHi: 'किताबें',
    icon: 'book-open',
    sortOrder: 4,
    isActive: true,
    expectedVersion: null,
    ...overrides,
  };
}

describe('launch taxonomy (ADR-0001)', () => {
  it('has three roots with four sub-categories each, in seed order', () => {
    const tree = buildCategoryTree(LAUNCH_TAXONOMY, { activeOnly: true });
    expect(tree.map((n) => n.key)).toEqual(['retail', 'food_beverage', 'services']);
    expect(tree.map((n) => n.children.map((c) => c.key))).toEqual([
      ['grocery', 'fashion', 'electronics', 'pharmacy'],
      ['cafe', 'restaurant', 'bakery', 'sweets'],
      ['salon_spa', 'repairs', 'fitness', 'education'],
    ]);
    expect(flattenCategoryKeys(tree)).toHaveLength(15);
    expect(LAUNCH_TAXONOMY.every((c) => c.nameHi.length > 0 && c.version === 1)).toBe(true);
  });
});

describe('validateCategoryDraft', () => {
  it('creates a sub-category under an existing parent', () => {
    const created = validateCategoryDraft(draft({ nameEn: '  Books  ' }), LAUNCH_TAXONOMY);
    expect(created).toEqual({
      ok: true,
      value: {
        key: 'books',
        parentKey: 'retail',
        nameEn: 'Books',
        nameHi: 'किताबें',
        icon: 'book-open',
        sortOrder: 4,
        isActive: true,
        version: 1,
      },
    });
  });

  it('refuses malformed keys, icons, names and sort orders', () => {
    const codes = [
      draft({ key: 'Books!' }),
      draft({ icon: 'Book Open' }),
      draft({ nameEn: '   ' }),
      draft({ nameHi: 'x'.repeat(81) }),
      draft({ sortOrder: -1 }),
    ].map((d) => {
      const r = validateCategoryDraft(d, LAUNCH_TAXONOMY);
      return r.ok ? 'ok' : r.error.code;
    });
    expect(codes).toEqual(Array(5).fill('VALIDATION_FAILED'));
  });

  it('refuses duplicate keys on create and unknown keys or stale versions on update', () => {
    const dup = validateCategoryDraft(draft({ key: 'grocery' }), LAUNCH_TAXONOMY);
    expect(dup.ok || dup.error.code).toBe('ADMIN_CATEGORY_EXISTS');
    const unknown = validateCategoryDraft(draft({ expectedVersion: 1 }), LAUNCH_TAXONOMY);
    expect(unknown.ok || unknown.error.code).toBe('ADMIN_CATEGORY_NOT_FOUND');
    const stale = validateCategoryDraft(
      draft({ key: 'grocery', expectedVersion: 7 }),
      LAUNCH_TAXONOMY,
    );
    expect(stale.ok || stale.error.code).toBe('CONFLICT');
    const updated = validateCategoryDraft(
      draft({ key: 'grocery', nameEn: 'Kirana', expectedVersion: 1 }),
      LAUNCH_TAXONOMY,
    );
    expect(updated.ok && updated.value.version).toBe(2);
  });

  it('refuses a missing parent and cycles', () => {
    const orphan = validateCategoryDraft(draft({ parentKey: 'nowhere' }), LAUNCH_TAXONOMY);
    expect(orphan.ok || orphan.error.code).toBe('ADMIN_CATEGORY_NOT_FOUND');
    const self = validateCategoryDraft(
      draft({ key: 'retail', parentKey: 'retail', expectedVersion: 1 }),
      LAUNCH_TAXONOMY,
    );
    expect(self.ok || self.error.code).toBe('ADMIN_CATEGORY_CYCLE');
    const underChild = validateCategoryDraft(
      draft({ key: 'retail', parentKey: 'grocery', nameEn: 'Retail', expectedVersion: 1 }),
      LAUNCH_TAXONOMY,
    );
    expect(underChild.ok || underChild.error.code).toBe('ADMIN_CATEGORY_CYCLE');
  });

  it(`limits nesting to ${CATEGORY_MAX_DEPTH} levels, counting the moved subtree`, () => {
    const third = validateCategoryDraft(
      draft({ key: 'organic', parentKey: 'grocery' }),
      LAUNCH_TAXONOMY,
    );
    expect(third.ok).toBe(true);
    if (!third.ok) return;
    const withThird: PlatformCategory[] = [...LAUNCH_TAXONOMY, third.value];
    const fourth = validateCategoryDraft(draft({ key: 'vegan', parentKey: 'organic' }), withThird);
    expect(fourth.ok || fourth.error.code).toBe('ADMIN_CATEGORY_TOO_DEEP');
    // moving the two-level "food_beverage" subtree under a sub-category would make it four deep
    const moved = validateCategoryDraft(
      draft({ key: 'food_beverage', parentKey: 'grocery', nameEn: 'F&B', expectedVersion: 1 }),
      withThird,
    );
    expect(moved.ok || moved.error.code).toBe('ADMIN_CATEGORY_TOO_DEEP');
  });
});

describe('planReorder', () => {
  it('assigns positions to every sibling', () => {
    const plan = planReorder(LAUNCH_TAXONOMY, 'retail', [
      'pharmacy',
      'grocery',
      'electronics',
      'fashion',
    ]);
    expect(plan).toEqual({
      ok: true,
      value: [
        { key: 'pharmacy', sortOrder: 0 },
        { key: 'grocery', sortOrder: 1 },
        { key: 'electronics', sortOrder: 2 },
        { key: 'fashion', sortOrder: 3 },
      ],
    });
    const roots = planReorder(LAUNCH_TAXONOMY, null, ['services', 'retail', 'food_beverage']);
    expect(roots.ok).toBe(true);
  });

  it('refuses missing, extra, duplicate and foreign keys and unknown parents', () => {
    const cases: [string | null, string[]][] = [
      ['retail', ['grocery', 'fashion', 'electronics']],
      ['retail', ['grocery', 'fashion', 'electronics', 'pharmacy', 'cafe']],
      ['retail', ['grocery', 'grocery', 'electronics', 'pharmacy']],
      [null, ['retail', 'services']],
    ];
    for (const [parent, keys] of cases) {
      const plan = planReorder(LAUNCH_TAXONOMY, parent, keys);
      expect(plan.ok || plan.error.code).toBe('ADMIN_CATEGORY_ORDER_MISMATCH');
    }
    const unknown = planReorder(LAUNCH_TAXONOMY, 'ghost', []);
    expect(unknown.ok || unknown.error.code).toBe('ADMIN_CATEGORY_NOT_FOUND');
  });
});

describe('buildCategoryTree', () => {
  it('hides an inactive node and its subtree from the public view only', () => {
    const categories = LAUNCH_TAXONOMY.map((c) =>
      c.key === 'retail' ? { ...c, isActive: false } : c,
    );
    const publicTree = buildCategoryTree(categories, { activeOnly: true });
    expect(publicTree.map((n) => n.key)).toEqual(['food_beverage', 'services']);
    expect(flattenCategoryKeys(publicTree)).not.toContain('grocery');
    const adminTree = buildCategoryTree(categories, { activeOnly: false });
    expect(adminTree[0]?.key).toBe('retail');
    expect(adminTree[0]?.children).toHaveLength(4);
  });

  it('orders siblings by sort order, then key', () => {
    const categories = LAUNCH_TAXONOMY.filter((c) => c.parentKey === null).map((c) => ({
      ...c,
      sortOrder: 0,
    }));
    expect(buildCategoryTree(categories, { activeOnly: true }).map((n) => n.key)).toEqual([
      'food_beverage',
      'retail',
      'services',
    ]);
  });
});
