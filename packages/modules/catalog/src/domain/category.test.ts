import { asId, type OrganizationId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  Category,
  categoryNamePath,
  childPath,
  depthOf,
  descendantsOf,
  isDescendantPath,
  planMove,
  type CategoryProps,
} from './category';
import { FIXTURE_ACTOR, FIXTURE_NOW, FIXTURE_ORG, fixtureIds } from './testing/fixtures';
import { type CategoryId } from './types';

const ids = fixtureIds('90000000-0000-4000-8000-');

function category(
  name: string,
  parent: CategoryProps | null,
  slug: string | null = null,
): Category {
  const result = Category.create({
    id: ids.next<'CategoryId'>(),
    organizationId: FIXTURE_ORG,
    name,
    slug,
    parent,
    sortOrder: 0,
    imageFileId: null,
    platformCategoryKey: null,
    actorId: FIXTURE_ACTOR,
    now: FIXTURE_NOW,
  });
  if (!result.ok) throw new Error(result.error.toString());
  return result.value;
}

describe('Category.create', () => {
  it('derives slug, path and depth from the parent', () => {
    const food = category(' Food  & Drink ', null);
    const snacks = category('Snacks', food.snapshot(), 'namkeen');
    expect(food.snapshot()).toMatchObject({
      name: 'Food & Drink',
      slug: 'food-drink',
      depth: 1,
      parentId: null,
    });
    expect(food.path).toBe(food.id);
    expect(snacks.snapshot()).toMatchObject({ slug: 'namkeen', depth: 2, parentId: food.id });
    expect(snacks.path).toBe(`${food.id}/${snacks.id}`);
    expect(childPath(null, asId<'CategoryId'>('x'))).toBe('x');
    expect(depthOf('a/b/c')).toBe(3);
    expect(isDescendantPath('a/b', 'a')).toBe(true);
    expect(isDescendantPath('ab', 'a')).toBe(false);
  });

  it('refuses empty names, bad slugs, foreign parents and a fifth level', () => {
    const base = {
      id: ids.next<'CategoryId'>(),
      organizationId: FIXTURE_ORG,
      slug: null,
      parent: null,
      sortOrder: 0,
      imageFileId: null,
      platformCategoryKey: null,
      actorId: FIXTURE_ACTOR,
      now: FIXTURE_NOW,
    };
    expect(Category.create({ ...base, name: '  ' }).ok).toBe(false);
    expect(Category.create({ ...base, name: 'Food', slug: 'Bad Slug' }).ok).toBe(false);
    const foreign = {
      ...category('Other', null).snapshot(),
      organizationId: asId<'OrganizationId'>(
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      ) as OrganizationId,
    };
    expect(Category.create({ ...base, name: 'Food', parent: foreign })).toMatchObject({
      ok: false,
      error: { code: 'CATALOG_CATEGORY_NOT_FOUND' },
    });
    const l1 = category('L1', null);
    const l2 = category('L2', l1.snapshot());
    const l3 = category('L3', l2.snapshot());
    const l4 = category('L4', l3.snapshot());
    expect(l4.depth).toBe(4);
    expect(Category.create({ ...base, name: 'L5', parent: l4.snapshot() })).toMatchObject({
      ok: false,
      error: { code: 'CATALOG_CATEGORY_TOO_DEEP' },
    });
  });

  it('updates editable fields with validation', () => {
    const food = category('Food', null);
    const later = new Date('2026-05-01T00:00:00.000Z');
    expect(
      food.update(
        {
          name: ' Grocery ',
          slug: 'grocery',
          sortOrder: 3,
          platformCategoryKey: 'grocery',
          imageFileId: null,
        },
        null,
        later,
      ).ok,
    ).toBe(true);
    expect(food.snapshot()).toMatchObject({
      name: 'Grocery',
      slug: 'grocery',
      sortOrder: 3,
      platformCategoryKey: 'grocery',
      updatedAt: later,
      updatedBy: null,
    });
    expect(food.update({ name: '' }, null, later).ok).toBe(false);
    expect(food.update({ slug: 'No' }, null, later).ok).toBe(false);
    expect(Category.rehydrate({ ...food.snapshot(), version: 4 }).version).toBe(4);
    expect(food.parentId).toBeNull();
    expect(food.organizationId).toBe(FIXTURE_ORG);
  });
});

describe('planMove', () => {
  const food = category('Food', null);
  const snacks = category('Snacks', food.snapshot());
  const chips = category('Chips', snacks.snapshot());
  const drinks = category('Drinks', null);
  const all = [food, snacks, chips, drinks].map((c) => c.snapshot());

  it('re-paths the subtree under the new parent and to the root', () => {
    const plan = planMove(
      snacks.snapshot(),
      drinks.snapshot(),
      descendantsOf(snacks.snapshot(), all),
    );
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.value).toEqual([
      { id: snacks.id, parentId: drinks.id, path: `${drinks.id}/${snacks.id}`, depth: 2 },
      {
        id: chips.id,
        parentId: snacks.id,
        path: `${drinks.id}/${snacks.id}/${chips.id}`,
        depth: 3,
      },
    ]);
    const toRoot = planMove(snacks.snapshot(), null, [chips.snapshot()]);
    expect(toRoot.ok && toRoot.value[0]).toMatchObject({
      parentId: null,
      path: snacks.id,
      depth: 1,
    });
    const applied = Category.rehydrate(snacks.snapshot());
    if (toRoot.ok && toRoot.value[0]) applied.relocate(toRoot.value[0], FIXTURE_ACTOR, FIXTURE_NOW);
    expect(applied.depth).toBe(1);
  });

  it('refuses cycles, foreign parents and moves that push descendants too deep', () => {
    expect(
      planMove(food.snapshot(), snacks.snapshot(), [snacks.snapshot(), chips.snapshot()]),
    ).toMatchObject({
      ok: false,
      error: { code: 'CATALOG_CATEGORY_CYCLE' },
    });
    expect(planMove(food.snapshot(), food.snapshot(), [])).toMatchObject({
      ok: false,
      error: { code: 'CATALOG_CATEGORY_CYCLE' },
    });
    const foreign = {
      ...drinks.snapshot(),
      organizationId: asId<'OrganizationId'>(
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      ) as OrganizationId,
    };
    expect(planMove(food.snapshot(), foreign, []).ok).toBe(false);
    const deep = category('Deep', chips.snapshot());
    expect(
      planMove(
        food.snapshot(),
        drinks.snapshot(),
        [snacks, chips, deep].map((c) => c.snapshot()),
      ),
    ).toMatchObject({
      ok: false,
      error: { code: 'CATALOG_CATEGORY_TOO_DEEP' },
    });
  });

  it('builds readable name paths', () => {
    const byId = new Map<string, CategoryProps>(all.map((c) => [c.id, c]));
    expect(categoryNamePath(chips.id, byId)).toBe('Food > Snacks > Chips');
    expect(categoryNamePath(null, byId)).toBeNull();
    expect(categoryNamePath(asId<'CategoryId'>('missing') as CategoryId, byId)).toBeNull();
    expect(descendantsOf(food.snapshot(), all).map((c) => c.id)).toEqual([snacks.id, chips.id]);
  });
});
