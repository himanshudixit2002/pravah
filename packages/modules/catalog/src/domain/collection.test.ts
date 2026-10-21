import { FixedClock, asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { Collection, validateProductIds, validateVisibilityWindow } from './collection';
import { FIXTURE_ACTOR, FIXTURE_NOW, FIXTURE_ORG, fixtureIds } from './testing/fixtures';
import { type ProductId } from './types';

const ids = fixtureIds('a0000000-0000-4000-8000-');
const P1 = asId<'ProductId'>('30000000-0000-4000-8000-000000000001') as ProductId;
const P2 = asId<'ProductId'>('30000000-0000-4000-8000-000000000002') as ProductId;

function collection(overrides: Partial<Parameters<typeof Collection.create>[0]> = {}): Collection {
  const result = Collection.create({
    id: ids.next<'CollectionId'>(),
    organizationId: FIXTURE_ORG,
    name: 'New arrivals',
    slug: null,
    description: null,
    visibleFrom: null,
    visibleUntil: null,
    sortOrder: 0,
    isFeatured: false,
    coverFileId: null,
    productIds: [P1, P2, P1],
    actorId: FIXTURE_ACTOR,
    now: FIXTURE_NOW,
    ...overrides,
  });
  if (!result.ok) throw new Error(result.error.toString());
  return result.value;
}

describe('Collection', () => {
  it('creates with a derived slug and de-duplicated products', () => {
    const c = collection({ description: '  Fresh picks ' });
    expect(c.snapshot()).toMatchObject({
      slug: 'new-arrivals',
      description: 'Fresh picks',
      productIds: [P1, P2],
      version: 1,
    });
    expect(c.organizationId).toBe(FIXTURE_ORG);
    expect(Collection.rehydrate({ ...c.snapshot(), version: 3 }).version).toBe(3);
  });

  it('validates name, slug, description, window and product count', () => {
    expect(() => collection({ name: ' ' })).toThrow();
    expect(() => collection({ slug: 'Bad!' })).toThrow();
    expect(() => collection({ description: 'x'.repeat(2001) })).toThrow();
    expect(() =>
      collection({ visibleFrom: new Date('2026-05-01'), visibleUntil: new Date('2026-04-01') }),
    ).toThrow();
    const tooMany = Array.from(
      { length: 501 },
      (_, i) => asId<'ProductId'>(`3000000${i}`) as ProductId,
    );
    expect(validateProductIds(tooMany).ok).toBe(false);
    expect(validateVisibilityWindow(new Date('nope'), null).ok).toBe(false);
    expect(validateVisibilityWindow(null, new Date('nope')).ok).toBe(false);
    expect(validateVisibilityWindow(new Date('2026-04-01'), new Date('2026-04-01')).ok).toBe(false);
    expect(validateVisibilityWindow(null, null).ok).toBe(true);
  });

  it('is visible only inside its window, measured by the injected clock', () => {
    const clock = new FixedClock('2026-04-01T00:00:00.000Z');
    const open = collection();
    expect(open.isVisibleAt(clock.now())).toBe(true);
    const scheduled = collection({
      visibleFrom: new Date('2026-04-10T00:00:00.000Z'),
      visibleUntil: new Date('2026-04-20T00:00:00.000Z'),
    });
    expect(scheduled.isVisibleAt(clock.now())).toBe(false);
    clock.advanceDays(9);
    expect(scheduled.isVisibleAt(clock.now())).toBe(true);
    clock.advanceDays(10);
    expect(scheduled.isVisibleAt(clock.now())).toBe(false);
    const fromOnly = collection({ visibleFrom: new Date('2026-04-10T00:00:00.000Z') });
    expect(fromOnly.isVisibleAt(new Date('2026-04-09T23:59:59.999Z'))).toBe(false);
    expect(fromOnly.isVisibleAt(new Date('2099-01-01T00:00:00.000Z'))).toBe(true);
    open.markDeleted(FIXTURE_ACTOR, clock.now());
    expect(open.isVisibleAt(clock.now())).toBe(false);
  });

  it('updates, reschedules and replaces products with validation', () => {
    const c = collection();
    const later = new Date('2026-04-02T00:00:00.000Z');
    expect(
      c.update(
        {
          name: 'Festive',
          slug: 'festive',
          description: null,
          sortOrder: 2,
          isFeatured: true,
          coverFileId: null,
        },
        FIXTURE_ACTOR,
        later,
      ).ok,
    ).toBe(true);
    expect(c.snapshot()).toMatchObject({
      name: 'Festive',
      slug: 'festive',
      sortOrder: 2,
      isFeatured: true,
      updatedAt: later,
    });
    expect(c.update({ name: '' }, null, later).ok).toBe(false);
    expect(c.update({ slug: 'x y' }, null, later).ok).toBe(false);
    expect(c.update({ description: 'x'.repeat(2001) }, null, later).ok).toBe(false);
    expect(c.setProducts([P2], null, later).ok).toBe(true);
    expect(c.snapshot().productIds).toEqual([P2]);
    expect(c.schedule(new Date('2026-05-01T00:00:00.000Z'), null, null, later).ok).toBe(true);
    expect(
      c.schedule(
        new Date('2026-05-01T00:00:00.000Z'),
        new Date('2026-04-01T00:00:00.000Z'),
        null,
        later,
      ),
    ).toMatchObject({
      ok: false,
      error: { code: 'CATALOG_INVALID_VISIBILITY_WINDOW' },
    });
  });
});
