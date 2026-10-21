import { Money, unwrapOrThrow, type IdGenerator, type OrganizationId } from '@pravah/kernel';
import { WELL_KNOWN, type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type ProductRepository } from '../../domain/ports';
import { Product, type MutationMeta } from '../../domain/product';
import { aDetails, aMeta, aPricing, aVariantDraft, anImage } from '../../domain/testing/fixtures';
import { type ProductId } from '../../domain/types';

export interface ProductRepositoryFixture {
  readonly repository: ProductRepository;
  readonly ids: IdGenerator;
  readonly organizationId: OrganizationId;
  readonly otherOrganizationId: OrganizationId;
  /** Names of the events the unit of work published, in order. */
  publishedEventNames(): readonly string[];
}

interface Seed {
  readonly name?: string;
  readonly slug?: string;
  readonly sku?: string;
  readonly barcode?: string | null;
  readonly organizationId?: OrganizationId;
  readonly status?: 'draft' | 'active';
  readonly now?: Date;
}

function product(ids: IdGenerator, seed: Seed = {}): Product {
  const now = seed.now ?? new Date('2026-04-01T09:00:00.000Z');
  return unwrapOrThrow(
    Product.create({
      id: ids.next<'ProductId'>(),
      organizationId: seed.organizationId ?? WELL_KNOWN.organizationA,
      details: aDetails({ name: seed.name ?? 'Masala Chai', slug: seed.slug ?? 'masala-chai' }),
      status: seed.status ?? 'active',
      hasVariants: false,
      optionAxes: [],
      variants: [aVariantDraft({ sku: seed.sku ?? 'CHAI-250', barcode: seed.barcode ?? null })],
      media: [anImage('40000000-0000-4000-8000-000000000001')],
      newVariantId: () => ids.next<'VariantId'>(),
      newMediaId: () => ids.next(),
      actorId: WELL_KNOWN.ownerA,
      now,
    }),
  );
}

const meta = (ids: IdGenerator, now = new Date('2026-04-02T09:00:00.000Z')): MutationMeta =>
  aMeta({ now, nextEventId: () => ids.next() });

export const productRepositoryContract: ContractSuite<ProductRepositoryFixture> = (factory) => {
  it('inserts and finds a product by id within its organization', async () => {
    const f = await factory();
    const created = product(f.ids);
    const inserted = await f.repository.insert(created);
    expect(inserted.ok).toBe(true);
    const found = await f.repository.findById(f.organizationId, created.id);
    expect(found.ok && found.value?.snapshot()).toMatchObject({
      id: created.id,
      slug: 'masala-chai',
      version: 1,
    });
    expect(found.ok && found.value?.defaultVariant?.sku).toBe('CHAI-250');
    const other = await f.repository.findById(f.otherOrganizationId, created.id);
    expect(other).toEqual({ ok: true, value: null });
    expect(await f.repository.count(f.organizationId)).toEqual({ ok: true, value: 1 });
  });

  it('refuses duplicate slugs, SKUs and barcodes within an organization but not across', async () => {
    const f = await factory();
    await f.repository.insert(product(f.ids, { barcode: '890' }));
    const sameSlug = await f.repository.insert(product(f.ids, { sku: 'OTHER' }));
    expect(!sameSlug.ok && sameSlug.error.code).toBe('CATALOG_SLUG_TAKEN');
    const sameSku = await f.repository.insert(product(f.ids, { slug: 'other' }));
    expect(!sameSku.ok && sameSku.error.code).toBe('CATALOG_SKU_TAKEN');
    const sameBarcode = await f.repository.insert(
      product(f.ids, { slug: 'third', sku: 'THIRD', barcode: '890' }),
    );
    expect(!sameBarcode.ok && sameBarcode.error.code).toBe('CATALOG_BARCODE_TAKEN');
    const elsewhere = await f.repository.insert(
      product(f.ids, { organizationId: f.otherOrganizationId, barcode: '890' }),
    );
    expect(elsewhere.ok).toBe(true);
    expect(await f.repository.slugExists(f.organizationId, 'masala-chai')).toEqual({
      ok: true,
      value: true,
    });
    expect(await f.repository.slugExists(f.organizationId, 'free')).toEqual({
      ok: true,
      value: false,
    });
  });

  it('returns the first product again for a repeated idempotency key', async () => {
    const f = await factory();
    const first = await f.repository.insert(product(f.ids), { idempotencyKey: 'k-1' });
    const again = await f.repository.insert(product(f.ids, { slug: 'different', sku: 'DIFF' }), {
      idempotencyKey: 'k-1',
    });
    expect(first.ok && again.ok && again.value.id).toBe(first.ok ? first.value.id : null);
    expect(await f.repository.count(f.organizationId)).toEqual({ ok: true, value: 1 });
  });

  it('saves with optimistic concurrency and publishes the collected events', async () => {
    const f = await factory();
    const created = product(f.ids);
    await f.repository.insert(created);
    const stale = unwrapOrThrow(await f.repository.findById(f.organizationId, created.id));
    if (stale === null) throw new Error('setup');
    unwrapOrThrow(created.updateDetails(aDetails({ name: 'Ginger Chai' }), undefined, meta(f.ids)));
    const saved = await f.repository.save(created);
    expect(saved.ok && saved.value.version).toBe(2);
    expect(created.version).toBe(2);
    expect(f.publishedEventNames()).toEqual(['ProductUpdated']);
    unwrapOrThrow(stale.updateDetails(aDetails({ name: 'Stale' }), undefined, meta(f.ids)));
    const conflict = await f.repository.save(stale);
    expect(!conflict.ok && conflict.error.code).toBe('CONFLICT');
    const reloaded = unwrapOrThrow(await f.repository.findById(f.organizationId, created.id));
    expect(reloaded?.snapshot().name).toBe('Ginger Chai');
  });

  it('persists publish flags and their events through setPublished', async () => {
    const f = await factory();
    const created = product(f.ids);
    await f.repository.insert(created);
    unwrapOrThrow(created.publish(true, meta(f.ids)));
    const published = await f.repository.setPublished(created);
    expect(published.ok && published.value.snapshot()).toMatchObject({
      isPublished: true,
      isFeatured: true,
    });
    expect(f.publishedEventNames()).toEqual(['ProductPublished']);
    unwrapOrThrow(created.unpublish(meta(f.ids)));
    const unpublished = await f.repository.setPublished(created);
    expect(unpublished.ok && unpublished.value.snapshot()).toMatchObject({
      isPublished: false,
      isFeatured: false,
    });
    expect(f.publishedEventNames()).toEqual(['ProductPublished', 'ProductUnpublished']);
  });

  it('lists with filters, sorting and keyset pagination', async () => {
    const f = await factory();
    const base = new Date('2026-04-01T09:00:00.000Z');
    for (let i = 0; i < 5; i += 1) {
      const p = product(f.ids, {
        name: `Item ${String.fromCharCode(69 - i)}`,
        slug: `item-${i}`,
        sku: `SKU-${i}`,
        status: i === 4 ? 'draft' : 'active',
        now: new Date(base.getTime() + i * 60_000),
      });
      await f.repository.insert(p);
    }
    const archived = product(f.ids, { name: 'Gone', slug: 'gone', sku: 'GONE' });
    await f.repository.insert(archived);
    unwrapOrThrow(archived.archive(meta(f.ids)));
    await f.repository.save(archived);
    const page1 = unwrapOrThrow(
      await f.repository.list({
        organizationId: f.organizationId,
        filter: {},
        sort: 'newest',
        page: { limit: 2 },
      }),
    );
    expect(page1.items.map((p) => p.snapshot().slug)).toEqual(['item-4', 'item-3']);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = unwrapOrThrow(
      await f.repository.list({
        organizationId: f.organizationId,
        filter: {},
        sort: 'newest',
        page: { limit: 2, cursor: page1.nextCursor ?? '' },
      }),
    );
    expect(page2.items.map((p) => p.snapshot().slug)).toEqual(['item-2', 'item-1']);
    const page3 = unwrapOrThrow(
      await f.repository.list({
        organizationId: f.organizationId,
        filter: {},
        sort: 'newest',
        page: { limit: 2, cursor: page2.nextCursor ?? '' },
      }),
    );
    expect(page3.items.map((p) => p.snapshot().slug)).toEqual(['item-0']);
    expect(page3.nextCursor).toBeNull();
    const byName = unwrapOrThrow(
      await f.repository.list({
        organizationId: f.organizationId,
        filter: { status: 'active' },
        sort: 'name',
        page: { limit: 10 },
      }),
    );
    expect(byName.items.map((p) => p.snapshot().name)).toEqual([
      'Item B',
      'Item C',
      'Item D',
      'Item E',
    ]);
    const drafts = unwrapOrThrow(
      await f.repository.list({
        organizationId: f.organizationId,
        filter: { status: 'draft' },
        sort: 'newest',
        page: { limit: 10 },
      }),
    );
    expect(drafts.items.map((p) => p.snapshot().slug)).toEqual(['item-4']);
    const all = unwrapOrThrow(
      await f.repository.list({
        organizationId: f.organizationId,
        filter: { status: 'all' },
        sort: 'updated',
        page: { limit: 10 },
      }),
    );
    expect(all.items).toHaveLength(6);
    expect(all.items[0]?.snapshot().slug).toBe('gone');
    const text = unwrapOrThrow(
      await f.repository.list({
        organizationId: f.organizationId,
        filter: { text: 'sku-2' },
        sort: 'newest',
        page: { limit: 10 },
      }),
    );
    expect(text.items.map((p) => p.snapshot().slug)).toEqual(['item-2']);
    const tagged = unwrapOrThrow(
      await f.repository.list({
        organizationId: f.organizationId,
        filter: { tag: 'tea' },
        sort: 'newest',
        page: { limit: 10 },
      }),
    );
    expect(tagged.items).toHaveLength(5);
    const bad = await f.repository.list({
      organizationId: f.organizationId,
      filter: {},
      sort: 'newest',
      page: { limit: 2, cursor: '!!' },
    });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION_FAILED');
    expect(await f.repository.count(f.organizationId)).toEqual({ ok: true, value: 5 });
    const none = unwrapOrThrow(
      await f.repository.list({
        organizationId: f.otherOrganizationId,
        filter: {},
        sort: 'newest',
        page: { limit: 10 },
      }),
    );
    expect(none.items).toEqual([]);
  });

  it('freezes snapshots for active variants only and ignores unknown ids', async () => {
    const f = await factory();
    const created = product(f.ids);
    await f.repository.insert(created);
    const variant = created.defaultVariant;
    if (variant === null) throw new Error('setup');
    const snapshots = unwrapOrThrow(
      await f.repository.snapshots(f.organizationId, [variant.id, f.ids.next<'VariantId'>()]),
    );
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]?.props).toMatchObject({
      productId: created.id,
      variantId: variant.id,
      sku: 'CHAI-250',
      categoryPath: null,
    });
    expect(snapshots[0]?.props.sellingPrice.equals(Money.fromMajor('100', 'INR'))).toBe(true);
    expect(await f.repository.snapshots(f.otherOrganizationId, [variant.id])).toEqual({
      ok: true,
      value: [],
    });
    unwrapOrThrow(
      created.setVariants(
        {
          hasVariants: false,
          optionAxes: [],
          variants: [aVariantDraft({ sku: 'NEW', pricing: aPricing() })],
          newVariantId: () => f.ids.next<'VariantId'>(),
        },
        meta(f.ids),
      ),
    );
    await f.repository.save(created);
    expect(unwrapOrThrow(await f.repository.snapshots(f.organizationId, [variant.id]))).toEqual([]);
  });

  it('finds several products by id, skipping archived ones and other tenants', async () => {
    const f = await factory();
    const a = product(f.ids);
    const b = product(f.ids, { slug: 'b', sku: 'B' });
    const c = product(f.ids, { slug: 'c', sku: 'C', organizationId: f.otherOrganizationId });
    await Promise.all([a, b, c].map((p) => f.repository.insert(p)));
    unwrapOrThrow(b.archive(meta(f.ids)));
    await f.repository.save(b);
    const found = unwrapOrThrow(
      await f.repository.findByIds(f.organizationId, [
        a.id,
        b.id,
        c.id,
        '00000000-0000-4000-8000-00000000dead' as ProductId,
      ]),
    );
    expect(found.map((p) => p.id)).toEqual([a.id]);
  });

  it('bulk edits selected products and reports skips with a reason', async () => {
    const f = await factory();
    const a = product(f.ids);
    const b = product(f.ids, { slug: 'tight', sku: 'TIGHT' });
    await f.repository.insert(a);
    await f.repository.insert(b);
    const tight = b.defaultVariant;
    if (tight === null) throw new Error('setup');
    unwrapOrThrow(
      b.setPricing(
        [{ variantId: tight.id, pricing: aPricing({ selling: Money.fromMajor('120', 'INR') }) }],
        meta(f.ids),
      ),
    );
    await f.repository.save(b);
    const outcomes = unwrapOrThrow(
      await f.repository.bulkEdit(
        f.organizationId,
        [a.id, b.id, f.ids.next<'ProductId'>()],
        { price: { field: 'selling', percent: 10 } },
        meta(f.ids),
      ),
    );
    expect(outcomes.map((o) => [o.status, o.reason])).toEqual([
      ['updated', null],
      ['skipped', 'CATALOG_SELLING_ABOVE_MRP'],
      ['skipped', 'CATALOG_PRODUCT_NOT_FOUND'],
    ]);
    const reloaded = unwrapOrThrow(await f.repository.findById(f.organizationId, a.id));
    expect(reloaded?.defaultVariant?.pricing.selling.toMajorString()).toBe('110.00');
    expect(f.publishedEventNames().filter((n) => n === 'ProductUpdated')).toHaveLength(2);
  });
};
