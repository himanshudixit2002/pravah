import { Money, asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { type MediaDraft } from './media';
import { Product } from './product';
import {
  aDetails,
  aMeta,
  aPricing,
  aProduct,
  aVariantDraft,
  anImage,
  fixtureIds,
} from './testing/fixtures';
import { type MediaId, type VariantId } from './types';

const IMAGE = '40000000-0000-4000-8000-000000000001';
const IMAGE_2 = '40000000-0000-4000-8000-000000000002';
const inr = (major: string) => Money.fromMajor(major, 'INR');
const ids = fixtureIds('80000000-0000-4000-8000-');
const newVariantId = (): VariantId => ids.next();
const newMediaId = (): MediaId => ids.next();

function eventNames(product: Product): string[] {
  return product.pullEvents().map((e) => e.name);
}

describe('Product.create', () => {
  it('builds an unpublished product with a default variant and primary image', () => {
    const product = aProduct();
    const s = product.snapshot();
    expect(s).toMatchObject({
      status: 'active',
      isPublished: false,
      isFeatured: false,
      publishedAt: null,
      primaryImageFileId: IMAGE,
      version: 1,
      deletedAt: null,
    });
    expect(product.defaultVariant?.sku).toBe('CHAI-250');
    expect(product.activeVariants).toHaveLength(1);
    expect(product.findVariant(asId('99999999-9999-4999-8999-999999999999'))).toBeNull();
    expect(product.pullEvents()).toEqual([]);
  });

  it('rejects invalid details, variants and media', () => {
    expect(() => aProduct({ details: { name: '' } })).toThrow();
    expect(() => aProduct({ variants: [] })).toThrow();
    expect(() => aProduct({ media: [anImage(IMAGE), anImage(IMAGE)] })).toThrow();
  });

  it('freezes product facts into a snapshot for a variant', () => {
    const product = aProduct();
    const variant = product.defaultVariant;
    if (variant === null) throw new Error('setup');
    const snapshot = product.snapshotFor(variant.id, 'Food');
    expect(snapshot.ok).toBe(true);
    if (snapshot.ok) {
      expect(snapshot.value.props).toMatchObject({
        productId: product.id,
        variantId: variant.id,
        name: 'Masala Chai',
        sku: 'CHAI-250',
        categoryPath: 'Food',
        hsnSac: '0902',
        taxRateBasisPoints: 500,
      });
    }
    const missing = product.snapshotFor(newVariantId(), null);
    expect(!missing.ok && missing.error.code).toBe('CATALOG_VARIANT_NOT_FOUND');
  });
});

describe('Product.updateDetails', () => {
  it('records changed fields and is a no-op when nothing changes', () => {
    const product = aProduct();
    const meta = aMeta();
    expect(product.updateDetails(aDetails(), undefined, meta)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(product.pullEvents()).toEqual([]);
    const changed = product.updateDetails(
      aDetails({ name: 'Ginger Chai', tags: ['tea', 'ginger'] }),
      undefined,
      meta,
    );
    expect(changed.ok).toBe(true);
    const [event] = product.pullEvents();
    expect(event).toMatchObject({
      name: 'ProductUpdated',
      organizationId: product.organizationId,
      actorId: meta.actorId,
      correlationId: 'corr-fixture',
      payload: { productId: product.id, changedFields: ['name', 'tags'] },
    });
    expect(product.snapshot().updatedBy).toBe(meta.actorId);
  });

  it('moves between draft and active through the state machine and unpublishes when deactivated', () => {
    const product = aProduct();
    const meta = aMeta();
    expect(product.publish(false, meta).ok).toBe(true);
    product.pullEvents();
    expect(product.updateDetails(aDetails(), 'draft', meta).ok).toBe(true);
    expect(product.status).toBe('draft');
    expect(product.isPublished).toBe(false);
    expect(eventNames(product)).toEqual(['ProductUnpublished', 'ProductUpdated']);
    expect(product.updateDetails(aDetails(), 'active', meta).ok).toBe(true);
    expect(product.status).toBe('active');
    expect(product.updateDetails(aDetails({ name: '' }), undefined, meta).ok).toBe(false);
  });
});

describe('variants, pricing and media', () => {
  it('replaces variants and reprices active ones', () => {
    const product = aProduct();
    const meta = aMeta();
    const set = product.setVariants(
      {
        hasVariants: true,
        optionAxes: [{ name: 'Size', values: ['S', 'M'] }],
        variants: [
          aVariantDraft({ sku: 'CHAI-S', options: { Size: 'S' } }),
          aVariantDraft({ sku: 'CHAI-M', options: { Size: 'M' } }),
        ],
        newVariantId,
      },
      meta,
    );
    expect(set.ok).toBe(true);
    expect(product.activeVariants.map((v) => v.sku)).toEqual(['CHAI-S', 'CHAI-M']);
    expect(product.snapshot().variants).toHaveLength(3);
    expect(eventNames(product)).toEqual(['ProductUpdated']);
    const small = product.activeVariants[0];
    if (small === undefined) throw new Error('setup');
    const priced = product.setPricing(
      [{ variantId: small.id, pricing: aPricing({ selling: inr('90') }) }],
      meta,
    );
    expect(priced.ok).toBe(true);
    expect(product.findVariant(small.id)?.pricing.selling.toMajorString()).toBe('90.00');
    const retired = product.snapshot().variants.find((v) => !v.isActive);
    if (retired === undefined) throw new Error('setup');
    expect(
      product.setPricing([{ variantId: retired.id, pricing: aPricing() }], meta),
    ).toMatchObject({
      ok: false,
      error: { code: 'CATALOG_VARIANT_NOT_FOUND' },
    });
    expect(
      product.setPricing(
        [{ variantId: small.id, pricing: aPricing({ selling: inr('999') }) }],
        meta,
      ).ok,
    ).toBe(false);
    expect(
      product.setVariants({ hasVariants: false, optionAxes: [], variants: [], newVariantId }, meta)
        .ok,
    ).toBe(false);
  });

  it('attaches media, keeps a published product illustrated and refuses bad lists', () => {
    const product = aProduct();
    const meta = aMeta();
    expect(
      product.setMedia([anImage(IMAGE_2, { isPrimary: true }), anImage(IMAGE)], newMediaId, meta)
        .ok,
    ).toBe(true);
    expect(product.snapshot().primaryImageFileId).toBe(IMAGE_2);
    expect(eventNames(product)).toEqual(['ProductUpdated']);
    expect(product.publish(false, meta).ok).toBe(true);
    const videoOnly: MediaDraft[] = [anImage(IMAGE, { kind: 'video' })];
    expect(product.setMedia(videoOnly, newMediaId, meta)).toMatchObject({
      ok: false,
      error: { code: 'CATALOG_MEDIA_REQUIRED' },
    });
    expect(product.setMedia([anImage(IMAGE), anImage(IMAGE)], newMediaId, meta).ok).toBe(false);
  });
});

describe('publishing', () => {
  it('requires an active product with an image and emits ProductPublished once', () => {
    const draft = aProduct({ status: 'draft' });
    expect(draft.publish(false, aMeta())).toMatchObject({
      ok: false,
      error: { code: 'CATALOG_NOT_PUBLISHABLE' },
    });
    const bare = aProduct({ media: [] });
    expect(bare.publish(false, aMeta())).toMatchObject({
      ok: false,
      error: { code: 'CATALOG_MEDIA_REQUIRED' },
    });
    const product = aProduct();
    const meta = aMeta();
    expect(product.publish(true, meta).ok).toBe(true);
    expect(product.snapshot()).toMatchObject({
      isPublished: true,
      isFeatured: true,
      publishedAt: meta.now,
    });
    expect(eventNames(product)).toEqual(['ProductPublished']);
    expect(product.publish(false, meta).ok).toBe(true);
    expect(product.snapshot().isFeatured).toBe(false);
    expect(eventNames(product)).toEqual(['ProductUpdated']);
    expect(product.publish(false, meta).ok).toBe(true);
    expect(product.pullEvents()).toEqual([]);
  });

  it('features only published products and unpublishes idempotently', () => {
    const product = aProduct();
    const meta = aMeta();
    expect(product.setFeatured(true, meta)).toMatchObject({
      ok: false,
      error: { code: 'CATALOG_NOT_PUBLISHED' },
    });
    expect(product.unpublish(meta)).toEqual({ ok: true, value: undefined });
    expect(product.pullEvents()).toEqual([]);
    product.publish(false, meta);
    product.pullEvents();
    expect(product.setFeatured(true, meta).ok).toBe(true);
    expect(product.setFeatured(true, meta).ok).toBe(true);
    expect(eventNames(product)).toEqual(['ProductUpdated']);
    expect(product.unpublish(meta).ok).toBe(true);
    // published_at is null whenever is_published is false (SQL check products_published_at_consistent)
    expect(product.snapshot()).toMatchObject({
      isPublished: false,
      isFeatured: false,
      publishedAt: null,
    });
    expect(eventNames(product)).toEqual(['ProductUnpublished']);
    expect(product.publish(false, aMeta({ now: new Date('2026-05-01T00:00:00.000Z') })).ok).toBe(
      true,
    );
    expect(product.snapshot().publishedAt).toEqual(new Date('2026-05-01T00:00:00.000Z'));
  });
});

describe('archive and restore', () => {
  it('archiving unpublishes, soft-deletes and freezes the product until restored', () => {
    const product = aProduct();
    const meta = aMeta();
    product.publish(false, meta);
    product.pullEvents();
    expect(product.archive(meta).ok).toBe(true);
    expect(product.snapshot()).toMatchObject({
      status: 'archived',
      isPublished: false,
      publishedAt: null,
      deletedAt: meta.now,
    });
    expect(eventNames(product)).toEqual(['ProductUnpublished', 'ProductUpdated']);
    expect(product.archive(meta)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_STATE_TRANSITION' },
    });
    expect(product.updateDetails(aDetails({ name: 'X' }), undefined, meta)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_STATE_TRANSITION' },
    });
    expect(product.setMedia([], newMediaId, meta).ok).toBe(false);
    expect(product.setPricing([], meta).ok).toBe(false);
    expect(product.publish(false, meta).ok).toBe(false);
    expect(product.restore(meta).ok).toBe(true);
    expect(product.snapshot()).toMatchObject({ status: 'draft', deletedAt: null });
    expect(eventNames(product)).toEqual(['ProductUpdated']);
    expect(product.restore(meta).ok).toBe(false);
  });

  it('rehydrates and replaces persisted state without validation', () => {
    const props = aProduct().snapshot();
    const product = Product.rehydrate({ ...props, version: 7 });
    expect(product.version).toBe(7);
    product.replaceProps({ ...props, version: 8 });
    expect(product.version).toBe(8);
  });
});
