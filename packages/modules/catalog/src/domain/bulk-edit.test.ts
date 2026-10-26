import { Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { applyBulkEdit, isEmptyPatch } from './bulk-edit';
import { aMeta, aPricing, aProduct, aVariantDraft } from './testing/fixtures';

const inr = (major: string) => Money.fromMajor(major, 'INR');

describe('bulk edit', () => {
  it('detects empty patches', () => {
    expect(isEmptyPatch({})).toBe(true);
    expect(isEmptyPatch({ addTags: [], removeTags: [] })).toBe(true);
    expect(isEmptyPatch({ categoryId: null })).toBe(false);
    expect(isEmptyPatch({ price: { field: 'selling', percent: 5 } })).toBe(false);
  });

  it('reprices active variants by a percentage and skips when MRP would be breached', () => {
    const product = aProduct({
      variants: [aVariantDraft({ pricing: aPricing({ selling: inr('100'), mrp: inr('105') }) })],
    });
    const meta = aMeta();
    expect(applyBulkEdit(product, { price: { field: 'selling', percent: 5 } }, meta)).toEqual({
      ok: true,
      value: ['pricing'],
    });
    expect(product.defaultVariant?.pricing.selling.toMajorString()).toBe('105.00');
    expect(product.pullEvents().map((e) => e.payload)).toEqual([
      { organizationId: product.organizationId, productId: product.id, changedFields: ['pricing'] },
    ]);
    const breach = applyBulkEdit(product, { price: { field: 'selling', percent: 1 } }, meta);
    expect(!breach.ok && breach.error.code).toBe('CATALOG_SELLING_ABOVE_MRP');
    expect(product.defaultVariant?.pricing.selling.toMajorString()).toBe('105.00');
    expect(
      applyBulkEdit(product, { price: { field: 'cost', percent: '-50', rounding: 'rupee' } }, meta)
        .ok,
    ).toBe(true);
    expect(product.defaultVariant?.pricing.cost?.toMajorString()).toBe('30.00');
    const unpriced = aProduct({
      variants: [aVariantDraft({ pricing: aPricing({ mrp: null, cost: null }) })],
    });
    expect(applyBulkEdit(unpriced, { price: { field: 'mrp', percent: 10 } }, meta).ok).toBe(true);
    expect(unpriced.defaultVariant?.pricing.mrp).toBeNull();
    expect(applyBulkEdit(unpriced, { price: { field: 'selling', percent: 'x' } }, meta).ok).toBe(
      false,
    );
  });

  it('changes tax, category, tags and status together', () => {
    const product = aProduct({ status: 'draft' });
    const meta = aMeta();
    const categoryId = product.snapshot().categoryId;
    const result = applyBulkEdit(
      product,
      {
        tax: { taxRateBasisPoints: 1800, isTaxInclusive: true },
        categoryId: '90000000-0000-4000-8000-000000000001' as never,
        addTags: ['Festive', 'tea'],
        removeTags: [],
        status: 'active',
      },
      meta,
    );
    expect(result).toEqual({ ok: true, value: ['tax', 'category', 'tags', 'status'] });
    expect(product.snapshot()).toMatchObject({
      tax: { hsnSac: '0902', taxRateBasisPoints: 1800, cessBasisPoints: 0, isTaxInclusive: true },
      categoryId: '90000000-0000-4000-8000-000000000001',
      tags: ['tea', 'festive'],
      status: 'active',
    });
    expect(categoryId).toBeNull();
    expect(applyBulkEdit(product, { removeTags: ['TEA'] }, meta)).toEqual({
      ok: true,
      value: ['tags'],
    });
    expect(product.snapshot().tags).toEqual(['festive']);
    // a removal matches the stored form of the tag, whatever its spacing or case
    expect(applyBulkEdit(product, { addTags: ['Gift  Pack'] }, meta).ok).toBe(true);
    expect(product.snapshot().tags).toEqual(['festive', 'gift pack']);
    expect(applyBulkEdit(product, { removeTags: [' GIFT   pack '] }, meta)).toEqual({
      ok: true,
      value: ['tags'],
    });
    expect(product.snapshot().tags).toEqual(['festive']);
    expect(
      applyBulkEdit(
        product,
        { addTags: ['festive'], status: 'active', categoryId: product.snapshot().categoryId },
        meta,
      ),
    ).toEqual({ ok: true, value: [] });
    expect(applyBulkEdit(product, { tax: { taxRateBasisPoints: 99_999 } }, meta).ok).toBe(false);
    expect(applyBulkEdit(product, { addTags: ['bad!'] }, meta).ok).toBe(false);
  });

  it('deactivating a published product unpublishes it; archived products and empty patches fail', () => {
    const product = aProduct();
    const meta = aMeta();
    product.publish(false, meta);
    product.pullEvents();
    expect(applyBulkEdit(product, { status: 'draft' }, meta).ok).toBe(true);
    expect(product.isPublished).toBe(false);
    expect(product.pullEvents().map((e) => e.name)).toEqual([
      'ProductUnpublished',
      'ProductUpdated',
    ]);
    expect(applyBulkEdit(product, {}, meta)).toMatchObject({
      ok: false,
      error: { code: 'CATALOG_EMPTY_PATCH' },
    });
    product.archive(meta);
    expect(applyBulkEdit(product, { status: 'active' }, meta)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_STATE_TRANSITION' },
    });
  });
});
