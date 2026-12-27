import type { ProductDto } from '@pravah/catalog';
import { describe, expect, it } from 'vitest';
import {
  ProductFormSchema,
  blankVariantRow,
  emptyProductForm,
  isEmptyPlan,
  mediaPayload,
  planUpdate,
  productToForm,
  toCreateInput,
  type ProductFormValues,
  type VariantRow,
} from './form-model';

const base = (): ProductFormValues => ({
  ...emptyProductForm({ unit: 'pcs' }),
  name: 'Masala chai',
  variants: [{ ...blankVariantRow(), isDefault: true, selling: '12000', mrp: '15000' }],
});

function issuesOf(values: ProductFormValues): Record<string, string> {
  const parsed = ProductFormSchema.safeParse(values);
  if (parsed.success) return {};
  return Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message]));
}

const withVariant = (patch: Partial<VariantRow>): ProductFormValues => {
  const values = base();
  const [first] = values.variants;
  return { ...values, variants: first ? [{ ...first, ...patch }] : [] };
};

describe('ProductFormSchema pricing', () => {
  it('accepts a selling price up to the MRP', () => {
    expect(issuesOf(withVariant({ selling: '15000' }))).toEqual({});
  });

  it('rejects a selling price above the MRP', () => {
    expect(issuesOf(withVariant({ selling: '15001' }))).toEqual({
      'variants.0.selling': 'CATALOG_SELLING_ABOVE_MRP',
    });
  });

  it('allows any selling price when there is no MRP, but requires one', () => {
    expect(issuesOf(withVariant({ mrp: null, selling: '99999999' }))).toEqual({});
    expect(issuesOf(withVariant({ selling: null }))).toEqual({ 'variants.0.selling': 'FIELD_REQUIRED' });
  });

  it('wants complete, increasing wholesale tiers that stay within the MRP', () => {
    const issues = issuesOf(
      withVariant({
        tiers: [
          { minQuantity: 10, price: '11000' },
          { minQuantity: 10, price: '16000' },
          { minQuantity: null, price: null },
        ],
      }),
    );
    expect(issues).toEqual({
      'variants.0.tiers.1.minQuantity': 'TIER_QUANTITY_ORDER',
      'variants.0.tiers.1.price': 'CATALOG_SELLING_ABOVE_MRP',
      'variants.0.tiers.2.minQuantity': 'FIELD_REQUIRED',
      'variants.0.tiers.2.price': 'FIELD_REQUIRED',
    });
  });
});

describe('ProductFormSchema structure', () => {
  it('requires a name and flags repeated SKUs and barcodes across variants', () => {
    const values: ProductFormValues = {
      ...base(),
      name: ' ',
      hasVariants: true,
      optionAxes: [{ name: 'Size', values: ['S', 'M'] }],
      variants: [
        { ...blankVariantRow({ Size: 'S' }), isDefault: true, selling: '100', sku: 'tea-s', barcode: '890' },
        { ...blankVariantRow({ Size: 'M' }), selling: '100', sku: 'TEA-S ', barcode: '890' },
      ],
    };
    expect(issuesOf(values)).toMatchObject({
      name: expect.any(String),
      'variants.1.sku': 'DUPLICATE_SKU',
      'variants.1.barcode': 'DUPLICATE_BARCODE',
    });
  });

  it('checks HSN codes for goods and SAC codes for services', () => {
    expect(issuesOf({ ...base(), hsnSac: '0902' })).toEqual({});
    expect(issuesOf({ ...base(), hsnSac: '998313' })).toEqual({ hsnSac: 'HSN_INVALID' });
    expect(issuesOf({ ...base(), type: 'service', hsnSac: '998313' })).toEqual({});
    expect(issuesOf({ ...base(), type: 'service', hsnSac: '0902' })).toEqual({ hsnSac: 'SAC_INVALID' });
  });

  it('needs named, distinct option axes with values when the product has variants', () => {
    const values: ProductFormValues = {
      ...base(),
      hasVariants: true,
      optionAxes: [
        { name: 'Size', values: ['S'] },
        { name: 'size', values: [] },
        { name: '', values: ['Red'] },
      ],
    };
    expect(issuesOf(values)).toEqual({
      'optionAxes.1.name': 'AXIS_NAME_DUPLICATE',
      'optionAxes.1.values': 'AXIS_VALUES_REQUIRED',
      'optionAxes.2.name': 'AXIS_NAME_REQUIRED',
    });
  });

  it('flags blank and repeated attribute keys but ignores empty rows', () => {
    const values: ProductFormValues = {
      ...base(),
      attributes: [
        { key: 'Origin', value: 'Assam' },
        { key: 'origin', value: 'Darjeeling' },
        { key: '', value: '500 g' },
        { key: '', value: '' },
      ],
    };
    expect(issuesOf(values)).toEqual({
      'attributes.1.key': 'ATTRIBUTE_KEY_DUPLICATE',
      'attributes.2.key': 'ATTRIBUTE_KEY_REQUIRED',
    });
  });
});

describe('toCreateInput', () => {
  it('maps a product with options to the catalog contract', () => {
    const values: ProductFormValues = {
      ...base(),
      hsnSac: '6109',
      taxRateBasisPoints: 500,
      tags: ['cotton'],
      attributes: [{ key: 'Fabric', value: 'Cotton' }],
      hasVariants: true,
      optionAxes: [{ name: 'Size', values: ['S', 'M'] }],
      variants: [
        { ...blankVariantRow({ Size: 'S' }), isDefault: true, selling: '49900', mrp: '59900', sku: 'tee-s' },
        { ...blankVariantRow({ Size: 'M' }), name: 'Medium', selling: '49900', reorderLevel: '2.5' },
      ],
    };
    const input = toCreateInput(values, 'INR', 'key-1');
    expect(input).toMatchObject({
      name: 'Masala chai',
      tax: { hsnSac: '6109', taxRateBasisPoints: 500, cessBasisPoints: 0, isTaxInclusive: false },
      tags: ['cotton'],
      attributes: { Fabric: 'Cotton' },
      hasVariants: true,
      optionAxes: [{ name: 'Size', values: ['S', 'M'] }],
      idempotencyKey: 'key-1',
    });
    expect(input.variants).toEqual([
      {
        name: null,
        options: { Size: 'S' },
        sku: 'tee-s',
        barcode: null,
        pricing: {
          currency: 'INR',
          mrp: { amount: '59900', currency: 'INR' },
          selling: { amount: '49900', currency: 'INR' },
          cost: null,
          wholesaleTiers: [],
        },
        isDefault: true,
        trackInventory: true,
        reorderLevel: null,
      },
      expect.objectContaining({ name: 'Medium', options: { Size: 'M' }, reorderLevel: '2.5' }),
    ]);
    expect('slug' in input).toBe(false);
  });

  it('makes the chosen (or first) image primary', () => {
    const media = [
      { fileId: 'video', kind: 'video' as const, altText: '', previewUrl: null },
      { fileId: 'a', kind: 'image' as const, altText: ' Front ', previewUrl: null },
      { fileId: 'b', kind: 'image' as const, altText: '', previewUrl: null },
    ];
    expect(mediaPayload({ media, primaryFileId: 'b' }).map((m) => [m.fileId, m.isPrimary, m.altText])).toEqual([
      ['video', false, null],
      ['a', false, 'Front'],
      ['b', true, null],
    ]);
    expect(mediaPayload({ media, primaryFileId: 'video' }).find((m) => m.isPrimary)?.fileId).toBe('a');
  });
});

const NOW = '2026-10-26T10:00:00.000Z';
const productDto: ProductDto = {
  id: '11111111-1111-4111-8111-111111111111',
  organizationId: '22222222-2222-4222-8222-222222222222',
  type: 'product',
  name: 'Masala chai',
  slug: 'masala-chai',
  description: null,
  status: 'active',
  categoryId: null,
  tags: ['tea'],
  tax: { hsnSac: '0902', taxRateBasisPoints: 500, cessBasisPoints: 0, isTaxInclusive: true },
  unit: 'pcs',
  attributes: {},
  hasVariants: false,
  optionAxes: [],
  isPublished: false,
  isFeatured: false,
  publishedAt: null,
  primaryImageFileId: null,
  variants: [
    {
      id: '33333333-3333-4333-8333-333333333333',
      name: null,
      options: {},
      sku: 'CHAI-250',
      barcode: null,
      pricing: {
        currency: 'INR',
        mrp: { amount: '15000', currency: 'INR' },
        selling: { amount: '12000', currency: 'INR' },
        cost: null,
        wholesaleTiers: [],
      },
      isDefault: true,
      isActive: true,
      trackInventory: true,
      reorderLevel: null,
      version: 1,
      createdAt: NOW,
      updatedAt: NOW,
    },
  ],
  media: [],
  version: 3,
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
};

describe('planUpdate', () => {
  const original = productToForm(productDto, { mediaUrls: {}, collectionIds: ['c1'] });

  it('sends nothing when nothing changed', () => {
    expect(isEmptyPlan(planUpdate(original, original, 'INR'))).toBe(true);
  });

  it('sends only the parts that changed', () => {
    const edited: ProductFormValues = {
      ...original,
      name: 'Masala chai 250 g',
      variants: original.variants.map((variant) => ({ ...variant, selling: '11000' })),
      isPublished: true,
      collectionIds: ['c2'],
    };
    const plan = planUpdate(edited, original, 'INR');
    expect(plan.details).toMatchObject({ name: 'Masala chai 250 g', tags: ['tea'] });
    expect(plan.variants?.variants[0]).toMatchObject({
      id: '33333333-3333-4333-8333-333333333333',
      pricing: { selling: { amount: '11000', currency: 'INR' } },
    });
    expect(plan.media).toBeNull();
    expect(plan.showcase).toEqual({ published: true, featured: false });
    expect(plan.collections).toEqual({ add: ['c2'], remove: ['c1'] });
  });

  it('sends a new slug only when it was edited', () => {
    const plan = planUpdate({ ...original, slug: 'chai' }, original, 'INR');
    expect(plan.details).toMatchObject({ slug: 'chai' });
    expect(planUpdate({ ...original, name: 'Tea' }, original, 'INR').details).not.toHaveProperty('slug');
  });
});
