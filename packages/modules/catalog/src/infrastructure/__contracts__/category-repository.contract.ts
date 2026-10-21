import { unwrapOrThrow, type IdGenerator, type OrganizationId } from '@pravah/kernel';
import { WELL_KNOWN, type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { Category, type CategoryProps } from '../../domain/category';
import { type CategoryRepository, type ProductRepository } from '../../domain/ports';
import { Product } from '../../domain/product';
import { aDetails, aVariantDraft } from '../../domain/testing/fixtures';
import { type CategoryId } from '../../domain/types';

export interface CategoryRepositoryFixture {
  readonly categories: CategoryRepository;
  readonly products: ProductRepository;
  readonly ids: IdGenerator;
  readonly organizationId: OrganizationId;
  readonly otherOrganizationId: OrganizationId;
}

const NOW = new Date('2026-04-01T09:00:00.000Z');

function node(
  ids: IdGenerator,
  name: string,
  parent: CategoryProps | null,
  organizationId = WELL_KNOWN.organizationA,
): Category {
  return unwrapOrThrow(
    Category.create({
      id: ids.next<'CategoryId'>(),
      organizationId,
      name,
      slug: null,
      parent,
      sortOrder: 0,
      imageFileId: null,
      platformCategoryKey: null,
      actorId: WELL_KNOWN.ownerA,
      now: NOW,
    }),
  );
}

export const categoryRepositoryContract: ContractSuite<CategoryRepositoryFixture> = (factory) => {
  it('inserts, finds, lists by path and answers slug availability per parent', async () => {
    const f = await factory();
    const food = unwrapOrThrow(await f.categories.insert(node(f.ids, 'Food', null)));
    const snacks = unwrapOrThrow(await f.categories.insert(node(f.ids, 'Snacks', food.snapshot())));
    const drinks = unwrapOrThrow(await f.categories.insert(node(f.ids, 'Drinks', null)));
    const found = await f.categories.findById(f.organizationId, snacks.id);
    expect(found.ok && found.value?.snapshot()).toMatchObject({
      name: 'Snacks',
      depth: 2,
      parentId: food.id,
      version: 1,
    });
    expect(await f.categories.findById(f.otherOrganizationId, snacks.id)).toEqual({
      ok: true,
      value: null,
    });
    const all = unwrapOrThrow(await f.categories.listAll(f.organizationId));
    expect(all.map((c) => c.id)).toEqual(
      [food.id, snacks.id, drinks.id].sort((a, b) => {
        const pa = all.find((c) => c.id === a)?.path ?? '';
        const pb = all.find((c) => c.id === b)?.path ?? '';
        return pa < pb ? -1 : 1;
      }),
    );
    expect(await f.categories.slugExists(f.organizationId, null, 'food')).toEqual({
      ok: true,
      value: true,
    });
    expect(await f.categories.slugExists(f.organizationId, food.id, 'snacks')).toEqual({
      ok: true,
      value: true,
    });
    expect(await f.categories.slugExists(f.organizationId, null, 'snacks')).toEqual({
      ok: true,
      value: false,
    });
    expect(await f.categories.slugExists(f.organizationId, null, 'food', food.id)).toEqual({
      ok: true,
      value: false,
    });
    const duplicate = await f.categories.insert(node(f.ids, 'Food', null));
    expect(!duplicate.ok && duplicate.error.code).toBe('CATALOG_SLUG_TAKEN');
    expect((await f.categories.insert(node(f.ids, 'Snacks', null))).ok).toBe(true);
  });

  it('saves with version checks', async () => {
    const f = await factory();
    const food = unwrapOrThrow(await f.categories.insert(node(f.ids, 'Food', null)));
    const stale = unwrapOrThrow(await f.categories.findById(f.organizationId, food.id));
    if (stale === null) throw new Error('setup');
    unwrapOrThrow(food.update({ name: 'Grocery' }, WELL_KNOWN.ownerA, NOW));
    const saved = await f.categories.save(food);
    expect(saved.ok && saved.value.snapshot()).toMatchObject({ name: 'Grocery', version: 2 });
    unwrapOrThrow(stale.update({ name: 'Old' }, WELL_KNOWN.ownerA, NOW));
    const conflict = await f.categories.save(stale);
    expect(!conflict.ok && conflict.error.code).toBe('CONFLICT');
  });

  it('moves a subtree atomically and refuses cycles and depth overflow', async () => {
    const f = await factory();
    const food = unwrapOrThrow(await f.categories.insert(node(f.ids, 'Food', null)));
    const snacks = unwrapOrThrow(await f.categories.insert(node(f.ids, 'Snacks', food.snapshot())));
    const chips = unwrapOrThrow(await f.categories.insert(node(f.ids, 'Chips', snacks.snapshot())));
    const salted = unwrapOrThrow(
      await f.categories.insert(node(f.ids, 'Salted', chips.snapshot())),
    );
    const drinks = unwrapOrThrow(await f.categories.insert(node(f.ids, 'Drinks', null)));
    const moved = unwrapOrThrow(await f.categories.move(f.organizationId, snacks.id, drinks.id));
    expect(moved.snapshot()).toMatchObject({
      parentId: drinks.id,
      depth: 2,
      path: `${drinks.id}/${snacks.id}`,
    });
    const all = unwrapOrThrow(await f.categories.listAll(f.organizationId));
    expect(all.find((c) => c.id === salted.id)).toMatchObject({
      depth: 4,
      path: `${drinks.id}/${snacks.id}/${chips.id}/${salted.id}`,
    });
    const cycle = await f.categories.move(f.organizationId, drinks.id, chips.id);
    expect(!cycle.ok && cycle.error.code).toBe('CATALOG_CATEGORY_CYCLE');
    const tooDeep = await f.categories.move(f.organizationId, snacks.id, food.id);
    expect(tooDeep.ok).toBe(true);
    const deeper = await f.categories.move(f.organizationId, chips.id, drinks.id);
    expect(deeper.ok).toBe(true);
    // food > snacks > drinks > chips > salted would be five levels deep.
    const overflow = await f.categories.move(f.organizationId, drinks.id, snacks.id);
    expect(!overflow.ok && overflow.error.code).toBe('CATALOG_CATEGORY_TOO_DEEP');
    const toRoot = unwrapOrThrow(await f.categories.move(f.organizationId, chips.id, null));
    expect(toRoot.snapshot()).toMatchObject({ parentId: null, depth: 1 });
    const missing = await f.categories.move(f.organizationId, f.ids.next<'CategoryId'>(), null);
    expect(!missing.ok && missing.error.code).toBe('CATALOG_CATEGORY_NOT_FOUND');
    const foreign = await f.categories.move(f.otherOrganizationId, food.id, null);
    expect(!foreign.ok && foreign.error.code).toBe('CATALOG_CATEGORY_NOT_FOUND');
  });

  it('removes a subtree and reassigns its products', async () => {
    const f = await factory();
    const food = unwrapOrThrow(await f.categories.insert(node(f.ids, 'Food', null)));
    const snacks = unwrapOrThrow(await f.categories.insert(node(f.ids, 'Snacks', food.snapshot())));
    const drinks = unwrapOrThrow(await f.categories.insert(node(f.ids, 'Drinks', null)));
    const product = unwrapOrThrow(
      Product.create({
        id: f.ids.next<'ProductId'>(),
        organizationId: f.organizationId,
        details: aDetails({ categoryId: snacks.id }),
        status: 'active',
        hasVariants: false,
        optionAxes: [],
        variants: [aVariantDraft()],
        media: [],
        newVariantId: () => f.ids.next<'VariantId'>(),
        newMediaId: () => f.ids.next(),
        actorId: WELL_KNOWN.ownerA,
        now: NOW,
      }),
    );
    await f.products.insert(product);
    const removed = unwrapOrThrow(await f.categories.remove(f.organizationId, food.id, drinks.id));
    expect(removed).toEqual({ deletedCategories: 2, reassignedProducts: 1 });
    expect(await f.categories.findById(f.organizationId, snacks.id)).toEqual({
      ok: true,
      value: null,
    });
    expect(unwrapOrThrow(await f.categories.listAll(f.organizationId)).map((c) => c.id)).toEqual([
      drinks.id,
    ]);
    const reloaded = unwrapOrThrow(await f.products.findById(f.organizationId, product.id));
    expect(reloaded?.snapshot().categoryId).toBe(drinks.id);
    expect(await f.categories.slugExists(f.organizationId, null, 'food')).toEqual({
      ok: true,
      value: false,
    });
    const gone = await f.categories.remove(f.organizationId, food.id, null);
    expect(!gone.ok && gone.error.code).toBe('CATALOG_CATEGORY_NOT_FOUND');
    const toNone = unwrapOrThrow(await f.categories.remove(f.organizationId, drinks.id, null));
    expect(toNone).toEqual({ deletedCategories: 1, reassignedProducts: 1 });
    expect(
      unwrapOrThrow(await f.products.findById(f.organizationId, product.id))?.snapshot().categoryId,
    ).toBeNull();
    const badTarget = await f.categories.remove(
      f.organizationId,
      drinks.id,
      '00000000-0000-4000-8000-00000000dead' as CategoryId,
    );
    expect(badTarget.ok).toBe(false);
  });
};
