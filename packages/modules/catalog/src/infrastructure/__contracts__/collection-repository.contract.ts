import { unwrapOrThrow, type IdGenerator, type OrganizationId } from '@pravah/kernel';
import { WELL_KNOWN, type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { Collection } from '../../domain/collection';
import { type CollectionRepository } from '../../domain/ports';
import { type ProductId } from '../../domain/types';

export interface CollectionRepositoryFixture {
  readonly collections: CollectionRepository;
  readonly ids: IdGenerator;
  readonly organizationId: OrganizationId;
  readonly otherOrganizationId: OrganizationId;
  /** Ids of products that exist in `organizationId` (the SQL has a foreign key on items). */
  readonly productIds: readonly ProductId[];
}

const NOW = new Date('2026-04-01T09:00:00.000Z');

function collection(
  f: CollectionRepositoryFixture,
  overrides: Partial<Parameters<typeof Collection.create>[0]> = {},
): Collection {
  return unwrapOrThrow(
    Collection.create({
      id: f.ids.next<'CollectionId'>(),
      organizationId: f.organizationId,
      name: 'New arrivals',
      slug: null,
      description: null,
      visibleFrom: null,
      visibleUntil: null,
      sortOrder: 0,
      isFeatured: false,
      coverFileId: null,
      productIds: f.productIds,
      actorId: WELL_KNOWN.ownerA,
      now: NOW,
      ...overrides,
    }),
  );
}

export const collectionRepositoryContract: ContractSuite<CollectionRepositoryFixture> = (
  factory,
) => {
  it('inserts with ordered items, finds, lists and checks slugs per organization', async () => {
    const f = await factory();
    const inserted = unwrapOrThrow(await f.collections.insert(collection(f)));
    expect(inserted.snapshot()).toMatchObject({
      slug: 'new-arrivals',
      productIds: f.productIds,
      version: 1,
    });
    const found = unwrapOrThrow(await f.collections.findById(f.organizationId, inserted.id));
    expect(found?.snapshot().productIds).toEqual(f.productIds);
    expect(await f.collections.findById(f.otherOrganizationId, inserted.id)).toEqual({
      ok: true,
      value: null,
    });
    expect(await f.collections.slugExists(f.organizationId, 'new-arrivals')).toEqual({
      ok: true,
      value: true,
    });
    expect(await f.collections.slugExists(f.organizationId, 'new-arrivals', inserted.id)).toEqual({
      ok: true,
      value: false,
    });
    expect(await f.collections.slugExists(f.otherOrganizationId, 'new-arrivals')).toEqual({
      ok: true,
      value: false,
    });
    const duplicate = await f.collections.insert(collection(f));
    expect(!duplicate.ok && duplicate.error.code).toBe('CATALOG_SLUG_TAKEN');
    expect(unwrapOrThrow(await f.collections.list(f.organizationId)).map((c) => c.id)).toEqual([
      inserted.id,
    ]);
    expect(unwrapOrThrow(await f.collections.list(f.otherOrganizationId))).toEqual([]);
  });

  it('saves with version checks, replaces items and soft-deletes', async () => {
    const f = await factory();
    const created = unwrapOrThrow(await f.collections.insert(collection(f)));
    const stale = unwrapOrThrow(await f.collections.findById(f.organizationId, created.id));
    if (stale === null) throw new Error('setup');
    const reversed = [...f.productIds].reverse().slice(0, 1);
    unwrapOrThrow(created.setProducts(reversed, WELL_KNOWN.ownerA, NOW));
    unwrapOrThrow(created.update({ name: 'Festive', isFeatured: true }, WELL_KNOWN.ownerA, NOW));
    const saved = unwrapOrThrow(await f.collections.save(created));
    expect(saved.snapshot()).toMatchObject({
      name: 'Festive',
      isFeatured: true,
      productIds: reversed,
      version: 2,
    });
    unwrapOrThrow(stale.update({ name: 'Old' }, WELL_KNOWN.ownerA, NOW));
    const conflict = await f.collections.save(stale);
    expect(!conflict.ok && conflict.error.code).toBe('CONFLICT');
    saved.markDeleted(WELL_KNOWN.ownerA, NOW);
    expect((await f.collections.save(saved)).ok).toBe(true);
    expect(await f.collections.findById(f.organizationId, created.id)).toEqual({
      ok: true,
      value: null,
    });
    expect(unwrapOrThrow(await f.collections.list(f.organizationId))).toEqual([]);
    expect(await f.collections.slugExists(f.organizationId, 'new-arrivals')).toEqual({
      ok: true,
      value: false,
    });
  });

  it('lists by sort order and filters by visibility window', async () => {
    const f = await factory();
    const later = unwrapOrThrow(
      await f.collections.insert(collection(f, { name: 'Later', sortOrder: 2 })),
    );
    const scheduled = unwrapOrThrow(
      await f.collections.insert(
        collection(f, {
          name: 'Diwali',
          sortOrder: 1,
          visibleFrom: new Date('2026-10-20T00:00:00.000Z'),
          visibleUntil: new Date('2026-11-05T00:00:00.000Z'),
        }),
      ),
    );
    const open = unwrapOrThrow(
      await f.collections.insert(collection(f, { name: 'Always', sortOrder: 1 })),
    );
    const all = unwrapOrThrow(await f.collections.list(f.organizationId));
    expect(all.map((c) => c.id)).toEqual([open.id, scheduled.id, later.id]);
    const before = unwrapOrThrow(
      await f.collections.list(f.organizationId, {
        visibleAt: new Date('2026-10-01T00:00:00.000Z'),
      }),
    );
    expect(before.map((c) => c.id)).toEqual([open.id, later.id]);
    const during = unwrapOrThrow(
      await f.collections.list(f.organizationId, {
        visibleAt: new Date('2026-10-25T00:00:00.000Z'),
      }),
    );
    expect(during.map((c) => c.id)).toEqual([open.id, scheduled.id, later.id]);
    const after = unwrapOrThrow(
      await f.collections.list(f.organizationId, {
        visibleAt: new Date('2026-11-05T00:00:00.000Z'),
      }),
    );
    expect(after.map((c) => c.id)).toEqual([open.id, later.id]);
  });
};
