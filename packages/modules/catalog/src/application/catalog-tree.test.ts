import { unwrapOrThrow } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { createCatalogTestKit, type CatalogTestKit } from '../infrastructure/test-kit';

let kit: CatalogTestKit;

beforeEach(() => {
  kit = createCatalogTestKit();
});

describe('categories', () => {
  it('creates nested categories with unique slugs per parent and a depth cap', async () => {
    const food = await kit.seedCategory('Food & Drink');
    expect(food).toMatchObject({ slug: 'food-drink', depth: 1, parentId: null, path: food.id });
    const snacks = await kit.seedCategory('Snacks', food.id);
    expect(snacks).toMatchObject({ depth: 2, parentId: food.id, path: `${food.id}/${snacks.id}` });
    const rootSnacks = await kit.seedCategory('Snacks');
    expect(rootSnacks.slug).toBe('snacks');
    const duplicate = await kit.createCategory.execute(
      { name: 'Snacks', slug: 'snacks', parentId: food.id },
      kit.ownerA,
    );
    expect(!duplicate.ok && duplicate.error.code).toBe('CATALOG_SLUG_TAKEN');
    const suffixed = await kit.seedCategory('Snacks', food.id);
    expect(suffixed.slug).toBe('snacks-2');
    const chips = await kit.seedCategory('Chips', snacks.id);
    const salted = await kit.seedCategory('Salted', chips.id);
    const tooDeep = await kit.createCategory.execute(
      { name: 'Extra', parentId: salted.id },
      kit.ownerA,
    );
    expect(!tooDeep.ok && tooDeep.error.code).toBe('CATALOG_CATEGORY_TOO_DEEP');
    const unknownParent = await kit.createCategory.execute(
      { name: 'X', parentId: '90000000-0000-4000-8000-000000000009' },
      kit.ownerA,
    );
    expect(!unknownParent.ok && unknownParent.error.code).toBe('CATALOG_CATEGORY_NOT_FOUND');
    const foreign = await kit.createCategory.execute({ name: 'X', parentId: food.id }, kit.ownerB);
    expect(!foreign.ok && foreign.error.code).toBe('CATALOG_CATEGORY_NOT_FOUND');
    const viewer = await kit.createCategory.execute(
      { name: 'X' },
      kit.context({ permissions: ['product.view'] }),
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    const listed = unwrapOrThrow(
      await kit.listCategories.execute({}, kit.context({ permissions: ['product.view'] })),
    );
    expect(listed.map((c) => c.name)).toEqual(
      expect.arrayContaining(['Food & Drink', 'Snacks', 'Chips', 'Salted']),
    );
    expect(listed.findIndex((c) => c.id === food.id)).toBeLessThan(
      listed.findIndex((c) => c.id === snacks.id),
    );
  });

  it('updates, moves and deletes with product reassignment', async () => {
    const food = await kit.seedCategory('Food');
    const snacks = await kit.seedCategory('Snacks', food.id);
    const chips = await kit.seedCategory('Chips', snacks.id);
    const drinks = await kit.seedCategory('Drinks');
    const renamed = unwrapOrThrow(
      await kit.updateCategory.execute(
        {
          categoryId: snacks.id,
          expectedVersion: 1,
          name: 'Namkeen',
          slug: 'namkeen',
          sortOrder: 5,
        },
        kit.ownerA,
      ),
    );
    expect(renamed).toMatchObject({ name: 'Namkeen', slug: 'namkeen', sortOrder: 5, version: 2 });
    const stale = await kit.updateCategory.execute(
      { categoryId: snacks.id, expectedVersion: 1, name: 'Old' },
      kit.ownerA,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const slugClash = await kit.updateCategory.execute(
      { categoryId: drinks.id, expectedVersion: 1, slug: 'food' },
      kit.ownerA,
    );
    expect(!slugClash.ok && slugClash.error.code).toBe('CATALOG_SLUG_TAKEN');
    const moved = unwrapOrThrow(
      await kit.moveCategory.execute({ categoryId: snacks.id, newParentId: drinks.id }, kit.ownerA),
    );
    expect(moved).toMatchObject({
      parentId: drinks.id,
      depth: 2,
      path: `${drinks.id}/${snacks.id}`,
    });
    const tree = unwrapOrThrow(await kit.listCategories.execute({}, kit.ownerA));
    expect(tree.find((c) => c.id === chips.id)?.path).toBe(`${drinks.id}/${snacks.id}/${chips.id}`);
    const same = unwrapOrThrow(
      await kit.moveCategory.execute({ categoryId: snacks.id, newParentId: drinks.id }, kit.ownerA),
    );
    expect(same.version).toBe(moved.version);
    const cycle = await kit.moveCategory.execute(
      { categoryId: drinks.id, newParentId: chips.id },
      kit.ownerA,
    );
    expect(!cycle.ok && cycle.error.code).toBe('CATALOG_CATEGORY_CYCLE');
    const product = await kit.seedProduct({ categoryId: chips.id });
    const intoSubtree = await kit.deleteCategory.execute(
      { categoryId: drinks.id, reassignTo: chips.id },
      kit.ownerA,
    );
    expect(!intoSubtree.ok && intoSubtree.error.code).toBe('CATALOG_CATEGORY_CYCLE');
    const removed = unwrapOrThrow(
      await kit.deleteCategory.execute({ categoryId: drinks.id, reassignTo: food.id }, kit.ownerA),
    );
    expect(removed).toEqual({ deletedCategories: 3, reassignedProducts: 1 });
    expect(
      unwrapOrThrow(await kit.getProduct.execute({ productId: product.id }, kit.ownerA)).categoryId,
    ).toBe(food.id);
    expect(
      unwrapOrThrow(await kit.listCategories.execute({}, kit.ownerA)).map((c) => c.id),
    ).toEqual([food.id]);
    const gone = await kit.deleteCategory.execute({ categoryId: drinks.id }, kit.ownerA);
    expect(!gone.ok && gone.error.code).toBe('CATALOG_CATEGORY_NOT_FOUND');
    const toNone = unwrapOrThrow(
      await kit.deleteCategory.execute({ categoryId: food.id }, kit.ownerA),
    );
    expect(toNone).toEqual({ deletedCategories: 1, reassignedProducts: 1 });
    expect(
      unwrapOrThrow(await kit.getProduct.execute({ productId: product.id }, kit.ownerA)).categoryId,
    ).toBeNull();
  });
});

describe('collections', () => {
  it('creates, updates, schedules and deletes collections behind the showcase feature', async () => {
    const chai = await kit.seedProduct();
    const tea = await kit.seedProduct({
      name: 'Green Tea',
      variants: [{ sku: 'TEA', pricing: { selling: { amount: '1', currency: 'INR' } } }],
    });
    kit.entitlements.deny('marketplace.showcase');
    const blocked = await kit.createCollection.execute(
      { name: 'New arrivals', productIds: [chai.id] },
      kit.ownerA,
    );
    expect(!blocked.ok && blocked.error.code).toBe('FEATURE_NOT_IN_PLAN');
    kit.entitlements.allow('marketplace.showcase');
    const unknown = await kit.createCollection.execute(
      { name: 'New arrivals', productIds: ['30000000-0000-4000-8000-00000000dead'] },
      kit.ownerA,
    );
    expect(!unknown.ok && unknown.error.code).toBe('CATALOG_PRODUCT_NOT_FOUND');
    const created = unwrapOrThrow(
      await kit.createCollection.execute(
        { name: 'New arrivals', productIds: [chai.id, tea.id, chai.id] },
        kit.ownerA,
      ),
    );
    expect(created).toMatchObject({
      slug: 'new-arrivals',
      productIds: [chai.id, tea.id],
      isVisible: true,
      version: 1,
    });
    const duplicate = await kit.createCollection.execute({ name: 'New arrivals' }, kit.ownerA);
    expect(duplicate.ok && duplicate.value.slug).toBe('new-arrivals-2');
    const updated = unwrapOrThrow(
      await kit.updateCollection.execute(
        {
          collectionId: created.id,
          expectedVersion: 1,
          name: 'Festive',
          isFeatured: true,
          productIds: [tea.id],
        },
        kit.ownerA,
      ),
    );
    expect(updated).toMatchObject({
      name: 'Festive',
      isFeatured: true,
      productIds: [tea.id],
      version: 2,
    });
    const badProducts = await kit.updateCollection.execute(
      {
        collectionId: created.id,
        expectedVersion: 2,
        productIds: ['30000000-0000-4000-8000-00000000dead'],
      },
      kit.ownerA,
    );
    expect(!badProducts.ok && badProducts.error.code).toBe('CATALOG_PRODUCT_NOT_FOUND');
    const stale = await kit.updateCollection.execute(
      { collectionId: created.id, expectedVersion: 1, name: 'Old' },
      kit.ownerA,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const scheduled = unwrapOrThrow(
      await kit.scheduleCollection.execute(
        {
          collectionId: created.id,
          expectedVersion: 2,
          visibleFrom: '2026-10-20T00:00:00.000Z',
          visibleUntil: '2026-11-05T00:00:00.000Z',
        },
        kit.ownerA,
      ),
    );
    expect(scheduled.isVisible).toBe(false);
    const inverted = await kit.scheduleCollection.execute(
      {
        collectionId: created.id,
        expectedVersion: 3,
        visibleFrom: '2026-11-05T00:00:00.000Z',
        visibleUntil: '2026-10-20T00:00:00.000Z',
      },
      kit.ownerA,
    );
    expect(!inverted.ok && inverted.error.code).toBe('CATALOG_INVALID_VISIBILITY_WINDOW');
    kit.harness.clock.set('2026-10-25T00:00:00.000Z');
    const viewer = kit.context({ permissions: ['product.view'] });
    expect(
      unwrapOrThrow(await kit.getCollection.execute({ collectionId: created.id }, viewer))
        .isVisible,
    ).toBe(true);
    expect(
      unwrapOrThrow(await kit.listCollections.execute({ visibleOnly: true }, viewer)).map(
        (c) => c.id,
      ),
    ).toEqual(expect.arrayContaining([created.id]));
    kit.harness.clock.set('2026-12-01T00:00:00.000Z');
    expect(
      unwrapOrThrow(await kit.listCollections.execute({ visibleOnly: true }, viewer)).map(
        (c) => c.id,
      ),
    ).not.toContain(created.id);
    expect(unwrapOrThrow(await kit.listCollections.execute({}, viewer)).map((c) => c.id)).toContain(
      created.id,
    );
    const deleted = unwrapOrThrow(
      await kit.deleteCollection.execute(
        { collectionId: created.id, expectedVersion: 3 },
        kit.ownerA,
      ),
    );
    expect(deleted.deletedAt).not.toBeNull();
    const gone = await kit.getCollection.execute({ collectionId: created.id }, viewer);
    expect(!gone.ok && gone.error.code).toBe('CATALOG_COLLECTION_NOT_FOUND');
    const foreign = await kit.getCollection.execute({ collectionId: created.id }, kit.ownerB);
    expect(!foreign.ok && foreign.error.code).toBe('CATALOG_COLLECTION_NOT_FOUND');
  });
});
