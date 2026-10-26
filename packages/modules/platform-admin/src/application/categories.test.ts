import { describe, expect, it } from 'vitest';
import { createPlatformAdminTestBed } from '../infrastructure/test-bed';

describe('category taxonomy', () => {
  it('serves the launch taxonomy to anyone', async () => {
    const bed = createPlatformAdminTestBed();
    const tree = await bed.module.queries.listCategoryTaxonomy.execute(
      {},
      bed.userCtx(bed.adminId, { actorId: null }),
    );
    expect(tree.ok && tree.value.nodes.map((n) => n.key)).toEqual([
      'retail',
      'food_beverage',
      'services',
    ]);
    expect(tree.ok && tree.value.keys).toHaveLength(15);
    expect(tree.ok && tree.value.nodes[1]?.children.map((c) => c.nameHi)).toEqual([
      'कैफ़े',
      'रेस्टोरेंट',
      'बेकरी',
      'मिठाई',
    ]);
  });

  it('creates and edits categories, hiding inactive ones from the public view only', async () => {
    const bed = createPlatformAdminTestBed();
    const created = await bed.module.useCases.upsertCategory.execute(
      {
        key: 'books',
        parentKey: 'retail',
        nameEn: 'Books',
        nameHi: 'किताबें',
        icon: 'book-open',
        sortOrder: 4,
      },
      bed.adminCtx(),
    );
    expect(created.ok && created.value).toMatchObject({ key: 'books', version: 1, isActive: true });
    const hidden = await bed.module.useCases.upsertCategory.execute(
      {
        key: 'books',
        parentKey: 'retail',
        nameEn: 'Books',
        nameHi: 'किताबें',
        isActive: false,
        expectedVersion: 1,
      },
      bed.adminCtx(),
    );
    expect(hidden.ok && hidden.value).toMatchObject({ version: 2, isActive: false, icon: null });
    const publicTree = await bed.module.queries.listCategoryTaxonomy.execute(
      { includeInactive: true },
      bed.userCtx(bed.adminId, { actorId: null }),
    );
    expect(publicTree.ok && publicTree.value.keys).not.toContain('books');
    const adminTree = await bed.module.queries.listCategoryTaxonomy.execute(
      { includeInactive: true },
      bed.adminCtx(),
    );
    expect(adminTree.ok && adminTree.value.keys).toContain('books');
    expect(bed.audit.trail.entries.map((e) => e.action)).toEqual([
      'platform_category.created',
      'platform_category.updated',
    ]);
  });

  it('refuses duplicates, stale versions, cycles and non-admins', async () => {
    const bed = createPlatformAdminTestBed();
    const results = await Promise.all([
      bed.module.useCases.upsertCategory.execute(
        { key: 'grocery', parentKey: 'retail', nameEn: 'Grocery', nameHi: 'किराना' },
        bed.adminCtx(),
      ),
      bed.module.useCases.upsertCategory.execute(
        {
          key: 'grocery',
          parentKey: 'retail',
          nameEn: 'Kirana',
          nameHi: 'किराना',
          expectedVersion: 3,
        },
        bed.adminCtx(),
      ),
      bed.module.useCases.upsertCategory.execute(
        {
          key: 'retail',
          parentKey: 'pharmacy',
          nameEn: 'Retail',
          nameHi: 'खुदरा',
          expectedVersion: 1,
        },
        bed.adminCtx(),
      ),
      bed.module.useCases.upsertCategory.execute(
        { key: 'toys', nameEn: 'Toys', nameHi: 'खिलौने' },
        bed.userCtx(bed.kit.user().id),
      ),
    ]);
    expect(results.map((r) => (r.ok ? 'ok' : r.error.code))).toEqual([
      'ADMIN_CATEGORY_EXISTS',
      'CONFLICT',
      'ADMIN_CATEGORY_CYCLE',
      'FORBIDDEN',
    ]);
  });

  it('reorders one sibling group', async () => {
    const bed = createPlatformAdminTestBed();
    const reordered = await bed.module.useCases.reorderCategories.execute(
      { parentKey: 'services', orderedKeys: ['fitness', 'education', 'salon_spa', 'repairs'] },
      bed.adminCtx(),
    );
    expect(reordered.ok && reordered.value.map((c) => [c.key, c.sortOrder])).toEqual([
      ['fitness', 0],
      ['education', 1],
      ['salon_spa', 2],
      ['repairs', 3],
    ]);
    const tree = await bed.module.queries.listCategoryTaxonomy.execute({}, bed.adminCtx());
    expect(tree.ok && tree.value.nodes[2]?.children.map((c) => c.key)).toEqual([
      'fitness',
      'education',
      'salon_spa',
      'repairs',
    ]);
    const mismatch = await bed.module.useCases.reorderCategories.execute(
      { parentKey: 'services', orderedKeys: ['fitness'] },
      bed.adminCtx(),
    );
    expect(mismatch.ok || mismatch.error.code).toBe('ADMIN_CATEGORY_ORDER_MISMATCH');
  });
});
