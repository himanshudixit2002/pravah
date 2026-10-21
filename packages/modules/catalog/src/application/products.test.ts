import { unwrapOrThrow } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  IMAGE_FILE,
  IMAGE_FILE_2,
  createCatalogTestKit,
  type CatalogTestKit,
} from '../infrastructure/test-kit';

let kit: CatalogTestKit;

beforeEach(() => {
  kit = createCatalogTestKit();
});

describe('CreateProduct', () => {
  it('creates an active product with a derived slug, default variant and primary image', async () => {
    const dto = unwrapOrThrow(await kit.createProduct.execute(kit.productInput(), kit.ownerA));
    expect(dto).toMatchObject({
      organizationId: WELL_KNOWN.organizationA,
      name: 'Masala Chai',
      slug: 'masala-chai',
      status: 'active',
      isPublished: false,
      primaryImageFileId: IMAGE_FILE,
      tax: { hsnSac: '0902', taxRateBasisPoints: 500, cessBasisPoints: 0, isTaxInclusive: false },
      version: 1,
    });
    expect(dto.variants).toHaveLength(1);
    expect(dto.variants[0]).toMatchObject({
      sku: 'CHAI-250',
      isDefault: true,
      pricing: { selling: { amount: '10000', currency: 'INR' } },
    });
    expect(dto.media[0]).toMatchObject({ fileId: IMAGE_FILE, isPrimary: true, sortOrder: 0 });
    expect(kit.harness.bus.published).toEqual([]);
  });

  it('suffixes the slug when taken and honours an explicit free slug', async () => {
    await kit.seedProduct();
    const second = await kit.seedProduct({
      variants: [{ sku: 'CHAI-500', pricing: { selling: { amount: '100', currency: 'INR' } } }],
    });
    expect(second.slug).toBe('masala-chai-2');
    const explicit = await kit.createProduct.execute(
      kit.productInput({
        slug: 'masala-chai',
        variants: [{ sku: 'X', pricing: { selling: { amount: '1', currency: 'INR' } } }],
      }),
      kit.ownerA,
    );
    expect(!explicit.ok && explicit.error.code).toBe('CATALOG_SLUG_TAKEN');
  });

  it('checks permission, organization, plan limit, category and files', async () => {
    const viewer = kit.context({ permissions: ['product.view'] });
    expect((await kit.createProduct.execute(kit.productInput(), viewer)).ok).toBe(false);
    const forbidden = await kit.createProduct.execute(kit.productInput(), viewer);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const anonymous = await kit.createProduct.execute(kit.productInput(), kit.anonymous);
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
    const noOrg = await kit.createProduct.execute(
      kit.productInput(),
      kit.context({ organizationId: null }),
    );
    expect(!noOrg.ok && noOrg.error.code).toBe('FORBIDDEN');
    kit.entitlements.setLimit('products', 50, 50);
    const limited = await kit.createProduct.execute(kit.productInput(), kit.ownerA);
    expect(!limited.ok && limited.error).toMatchObject({
      code: 'LIMIT_EXCEEDED',
      details: { limit: 'products', max: 50 },
    });
    kit.entitlements.setLimit('products', 50, 49);
    const missingCategory = await kit.createProduct.execute(
      kit.productInput({ categoryId: '90000000-0000-4000-8000-000000000009' }),
      kit.ownerA,
    );
    expect(!missingCategory.ok && missingCategory.error.code).toBe('CATALOG_CATEGORY_NOT_FOUND');
    const missingFile = await kit.createProduct.execute(
      kit.productInput({ media: [{ fileId: '40000000-0000-4000-8000-00000000dead' }] }),
      kit.ownerA,
    );
    expect(!missingFile.ok && missingFile.error.code).toBe('CATALOG_FILE_NOT_FOUND');
    const invalid = await kit.createProduct.execute({ name: '', variants: [] }, kit.ownerA);
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const unknownCurrency = await kit.createProduct.execute(
      kit.productInput({
        variants: [{ sku: 'Q', pricing: { selling: { amount: '1', currency: 'QQQ' } } }],
      }),
      kit.ownerA,
    );
    expect(!unknownCurrency.ok && unknownCurrency.error.code).toBe('VALIDATION_FAILED');
    const aboveMrp = await kit.createProduct.execute(
      kit.productInput({
        variants: [
          {
            sku: 'Q',
            pricing: {
              selling: { amount: '200', currency: 'INR' },
              mrp: { amount: '100', currency: 'INR' },
            },
          },
        ],
      }),
      kit.ownerA,
    );
    expect(!aboveMrp.ok && aboveMrp.error.code).toBe('CATALOG_SELLING_ABOVE_MRP');
  });

  it('is idempotent on the idempotency key and refuses a SKU used by another product', async () => {
    const first = await kit.seedProduct({ idempotencyKey: 'form-1' });
    const again = await kit.seedProduct({ idempotencyKey: 'form-1', name: 'Other' });
    expect(again.id).toBe(first.id);
    const clash = await kit.createProduct.execute(kit.productInput({ name: 'Clash' }), kit.ownerA);
    expect(!clash.ok && clash.error.code).toBe('CATALOG_SKU_TAKEN');
    const otherOrg = await kit.createProduct.execute(kit.productInput(), kit.ownerB);
    expect(otherOrg.ok).toBe(true);
  });

  it('creates option variants with reorder levels in the product unit', async () => {
    const dto = await kit.seedProduct({
      unit: 'kg',
      hasVariants: true,
      optionAxes: [{ name: 'Size', values: ['250g', '1kg'] }],
      variants: [
        {
          sku: 'CHAI-250',
          options: { Size: '250g' },
          pricing: { selling: { amount: '10000', currency: 'INR' } },
          reorderLevel: '2.5',
        },
        {
          sku: 'CHAI-1K',
          options: { size: '1KG' },
          pricing: { selling: { amount: '35000', currency: 'INR' } },
          isDefault: true,
        },
      ],
    });
    expect(dto.variants.map((v) => [v.name, v.isDefault, v.reorderLevel])).toEqual([
      ['250g', false, '2.5'],
      ['1kg', true, null],
    ]);
  });
});

describe('UpdateProduct', () => {
  it('patches details with a version check and emits ProductUpdated', async () => {
    const created = await kit.seedProduct();
    const updated = unwrapOrThrow(
      await kit.updateProduct.execute(
        {
          productId: created.id,
          expectedVersion: 1,
          name: 'Ginger Chai',
          tags: ['Tea', 'ginger'],
          tax: { taxRateBasisPoints: 1200 },
        },
        kit.ownerA,
      ),
    );
    expect(updated).toMatchObject({
      name: 'Ginger Chai',
      tags: ['tea', 'ginger'],
      tax: { hsnSac: '0902', taxRateBasisPoints: 1200 },
      version: 2,
    });
    expect(kit.harness.bus.ofName('ProductUpdated').map((e) => e.payload.changedFields)).toEqual([
      ['name', 'tags', 'tax'],
    ]);
    const stale = await kit.updateProduct.execute(
      { productId: created.id, expectedVersion: 1, name: 'Stale' },
      kit.ownerA,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const missing = await kit.updateProduct.execute(
      { productId: '30000000-0000-4000-8000-00000000dead', expectedVersion: 1 },
      kit.ownerA,
    );
    expect(!missing.ok && missing.error.code).toBe('CATALOG_PRODUCT_NOT_FOUND');
    const foreign = await kit.updateProduct.execute(
      { productId: created.id, expectedVersion: 2, name: 'Hack' },
      kit.ownerB,
    );
    expect(!foreign.ok && foreign.error.code).toBe('CATALOG_PRODUCT_NOT_FOUND');
  });

  it('validates slug and category changes and moves between draft and active', async () => {
    const created = await kit.seedProduct();
    const other = await kit.seedProduct({
      name: 'Other',
      variants: [{ sku: 'O', pricing: { selling: { amount: '1', currency: 'INR' } } }],
    });
    const slugTaken = await kit.updateProduct.execute(
      { productId: created.id, expectedVersion: 1, slug: other.slug },
      kit.ownerA,
    );
    expect(!slugTaken.ok && slugTaken.error.code).toBe('CATALOG_SLUG_TAKEN');
    const badCategory = await kit.updateProduct.execute(
      {
        productId: created.id,
        expectedVersion: 1,
        categoryId: '90000000-0000-4000-8000-000000000009',
      },
      kit.ownerA,
    );
    expect(!badCategory.ok && badCategory.error.code).toBe('CATALOG_CATEGORY_NOT_FOUND');
    const category = await kit.seedCategory('Tea');
    const moved = unwrapOrThrow(
      await kit.updateProduct.execute(
        {
          productId: created.id,
          expectedVersion: 1,
          categoryId: category.id,
          status: 'draft',
          description: null,
        },
        kit.ownerA,
      ),
    );
    expect(moved).toMatchObject({ categoryId: category.id, status: 'draft', description: null });
    const unchanged = unwrapOrThrow(
      await kit.updateProduct.execute({ productId: created.id, expectedVersion: 2 }, kit.ownerA),
    );
    expect(unchanged.version).toBe(3);
    const cleared = unwrapOrThrow(
      await kit.updateProduct.execute(
        { productId: created.id, expectedVersion: 3, categoryId: null },
        kit.ownerA,
      ),
    );
    expect(cleared.categoryId).toBeNull();
  });
});

describe('variants, pricing and media', () => {
  it('replaces variants and reprices them', async () => {
    const created = await kit.seedProduct();
    const withSizes = unwrapOrThrow(
      await kit.setVariants.execute(
        {
          productId: created.id,
          expectedVersion: 1,
          hasVariants: true,
          optionAxes: [{ name: 'Size', values: ['S', 'M'] }],
          variants: [
            {
              id: created.variants[0]?.id,
              sku: 'CHAI-250',
              options: { Size: 'S' },
              pricing: { selling: { amount: '10000', currency: 'INR' } },
            },
            {
              sku: 'CHAI-500',
              options: { Size: 'M' },
              pricing: { selling: { amount: '18000', currency: 'INR' } },
            },
          ],
        },
        kit.ownerA,
      ),
    );
    expect(withSizes.variants.filter((v) => v.isActive).map((v) => v.sku)).toEqual([
      'CHAI-250',
      'CHAI-500',
    ]);
    expect(withSizes.variants[0]?.id).toBe(created.variants[0]?.id);
    const medium = withSizes.variants[1];
    if (medium === undefined) throw new Error('setup');
    const repriced = unwrapOrThrow(
      await kit.setPricing.execute(
        {
          productId: created.id,
          expectedVersion: 2,
          entries: [
            {
              variantId: medium.id,
              pricing: {
                selling: { amount: '17000', currency: 'INR' },
                mrp: { amount: '20000', currency: 'INR' },
                wholesaleTiers: [{ minQuantity: 10, price: { amount: '16000', currency: 'INR' } }],
              },
            },
          ],
        },
        kit.ownerA,
      ),
    );
    expect(repriced.variants[1]?.pricing).toMatchObject({
      selling: { amount: '17000' },
      mrp: { amount: '20000' },
      wholesaleTiers: [{ minQuantity: 10 }],
    });
    const unknown = await kit.setPricing.execute(
      {
        productId: created.id,
        expectedVersion: 3,
        entries: [
          {
            variantId: '60000000-0000-4000-8000-00000000dead',
            pricing: { selling: { amount: '1', currency: 'INR' } },
          },
        ],
      },
      kit.ownerA,
    );
    expect(!unknown.ok && unknown.error.code).toBe('CATALOG_VARIANT_NOT_FOUND');
    const stale = await kit.setVariants.execute(
      {
        productId: created.id,
        expectedVersion: 1,
        hasVariants: false,
        variants: [{ sku: 'X', pricing: { selling: { amount: '1', currency: 'INR' } } }],
      },
      kit.ownerA,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const dupSku = await kit.setVariants.execute(
      {
        productId: created.id,
        expectedVersion: 3,
        hasVariants: false,
        variants: [{ sku: 'chai-250', pricing: { selling: { amount: '1', currency: 'INR' } } }],
      },
      kit.ownerA,
    );
    expect(dupSku.ok).toBe(true);
  });

  it('attaches, reorders and validates media', async () => {
    const created = await kit.seedProduct();
    const reordered = unwrapOrThrow(
      await kit.uploadMedia.execute(
        {
          productId: created.id,
          expectedVersion: 1,
          media: [
            { fileId: IMAGE_FILE_2, altText: 'Back' },
            { fileId: IMAGE_FILE, isPrimary: true },
          ],
        },
        kit.ownerA,
      ),
    );
    expect(reordered.media.map((m) => [m.fileId, m.isPrimary, m.sortOrder])).toEqual([
      [IMAGE_FILE_2, false, 0],
      [IMAGE_FILE, true, 1],
    ]);
    expect(reordered.media[1]?.id).toBe(created.media[0]?.id);
    const unknownFile = await kit.uploadMedia.execute(
      {
        productId: created.id,
        expectedVersion: 2,
        media: [{ fileId: '40000000-0000-4000-8000-00000000dead' }],
      },
      kit.ownerA,
    );
    expect(!unknownFile.ok && unknownFile.error.code).toBe('CATALOG_FILE_NOT_FOUND');
    const twoPrimary = await kit.uploadMedia.execute(
      {
        productId: created.id,
        expectedVersion: 2,
        media: [
          { fileId: IMAGE_FILE, isPrimary: true },
          { fileId: IMAGE_FILE_2, isPrimary: true },
        ],
      },
      kit.ownerA,
    );
    expect(!twoPrimary.ok && twoPrimary.error.code).toBe('CATALOG_INVALID_MEDIA');
    const cleared = unwrapOrThrow(
      await kit.uploadMedia.execute(
        { productId: created.id, expectedVersion: 2, media: [] },
        kit.ownerA,
      ),
    );
    expect(cleared.primaryImageFileId).toBeNull();
  });
});

describe('publishing, featuring, archiving', () => {
  it('publishes an illustrated active product and emits ProductPublished', async () => {
    const created = await kit.seedProduct();
    const published = unwrapOrThrow(
      await kit.publishToMarketplace.execute({ productId: created.id }, kit.ownerA),
    );
    expect(published).toMatchObject({
      isPublished: true,
      isFeatured: false,
      publishedAt: kit.harness.clock.now().toISOString(),
    });
    expect(kit.harness.bus.published.map((e) => e.name)).toEqual(['ProductPublished']);
    expect(kit.harness.bus.published[0]).toMatchObject({
      organizationId: WELL_KNOWN.organizationA,
      actorId: WELL_KNOWN.ownerA,
      correlationId: 'corr-test',
    });
    const bare = await kit.seedProduct({
      name: 'Bare',
      media: [],
      variants: [{ sku: 'BARE', pricing: { selling: { amount: '1', currency: 'INR' } } }],
    });
    const noImage = await kit.publishToMarketplace.execute({ productId: bare.id }, kit.ownerA);
    expect(!noImage.ok && noImage.error.code).toBe('CATALOG_MEDIA_REQUIRED');
    const draft = await kit.seedProduct({
      name: 'Draft',
      status: 'draft',
      variants: [{ sku: 'DRAFT', pricing: { selling: { amount: '1', currency: 'INR' } } }],
    });
    const notActive = await kit.publishToMarketplace.execute({ productId: draft.id }, kit.ownerA);
    expect(!notActive.ok && notActive.error.code).toBe('CATALOG_NOT_PUBLISHABLE');
    const manager = kit.context({ permissions: ['product.manage'] });
    const forbidden = await kit.publishToMarketplace.execute({ productId: created.id }, manager);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
  });

  it('needs the showcase feature to feature, and unpublishes idempotently', async () => {
    const created = await kit.seedProduct();
    kit.entitlements.deny('marketplace.showcase');
    const basic = unwrapOrThrow(
      await kit.publishToMarketplace.execute(
        { productId: created.id, featured: false },
        kit.ownerA,
      ),
    );
    expect(basic.isPublished).toBe(true);
    const featured = await kit.featureProduct.execute(
      { productId: created.id, featured: true },
      kit.ownerA,
    );
    expect(!featured.ok && featured.error.code).toBe('FEATURE_NOT_IN_PLAN');
    const publishFeatured = await kit.publishToMarketplace.execute(
      { productId: created.id, featured: true },
      kit.ownerA,
    );
    expect(!publishFeatured.ok && publishFeatured.error.code).toBe('FEATURE_NOT_IN_PLAN');
    kit.entitlements.allow('marketplace.showcase');
    expect(
      unwrapOrThrow(
        await kit.featureProduct.execute({ productId: created.id, featured: true }, kit.ownerA),
      ).isFeatured,
    ).toBe(true);
    expect(
      unwrapOrThrow(
        await kit.featureProduct.execute({ productId: created.id, featured: false }, kit.ownerA),
      ).isFeatured,
    ).toBe(false);
    const unpublished = unwrapOrThrow(
      await kit.unpublishProduct.execute({ productId: created.id }, kit.ownerA),
    );
    expect(unpublished.isPublished).toBe(false);
    const again = unwrapOrThrow(
      await kit.unpublishProduct.execute({ productId: created.id }, kit.ownerA),
    );
    expect(again.version).toBe(unpublished.version);
    expect(kit.harness.bus.published.map((e) => e.name)).toEqual([
      'ProductPublished',
      'ProductUpdated',
      'ProductUpdated',
      'ProductUnpublished',
    ]);
    const notPublished = await kit.featureProduct.execute(
      { productId: created.id, featured: true },
      kit.ownerA,
    );
    expect(!notPublished.ok && notPublished.error.code).toBe('CATALOG_NOT_PUBLISHED');
  });

  it('archives (unpublishing and freeing the plan slot) and restores under the limit', async () => {
    const created = await kit.seedProduct();
    await kit.publishToMarketplace.execute({ productId: created.id }, kit.ownerA);
    kit.harness.bus.clear();
    const archived = unwrapOrThrow(
      await kit.archiveProduct.execute({ productId: created.id, expectedVersion: 2 }, kit.ownerA),
    );
    expect(archived).toMatchObject({ status: 'archived', isPublished: false });
    expect(archived.deletedAt).not.toBeNull();
    expect(kit.harness.bus.published.map((e) => e.name)).toEqual([
      'ProductUnpublished',
      'ProductUpdated',
    ]);
    expect(unwrapOrThrow(await kit.deps.products.count(WELL_KNOWN.organizationA))).toBe(0);
    const twice = await kit.archiveProduct.execute({ productId: created.id }, kit.ownerA);
    expect(!twice.ok && twice.error.code).toBe('INVALID_STATE_TRANSITION');
    const edit = await kit.updateProduct.execute(
      { productId: created.id, expectedVersion: 3, name: 'X' },
      kit.ownerA,
    );
    expect(!edit.ok && edit.error.code).toBe('INVALID_STATE_TRANSITION');
    kit.entitlements.setLimit('products', 1, 1);
    const blocked = await kit.restoreProduct.execute({ productId: created.id }, kit.ownerA);
    expect(!blocked.ok && blocked.error.code).toBe('LIMIT_EXCEEDED');
    kit.entitlements.setLimit('products', 1, 0);
    const restored = unwrapOrThrow(
      await kit.restoreProduct.execute({ productId: created.id, expectedVersion: 3 }, kit.ownerA),
    );
    expect(restored).toMatchObject({ status: 'draft', deletedAt: null, version: 4 });
    const stale = await kit.archiveProduct.execute(
      { productId: created.id, expectedVersion: 1 },
      kit.ownerA,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
  });
});

describe('queries', () => {
  it('gets, lists, searches, looks up by barcode and freezes snapshots', async () => {
    const category = await kit.seedCategory('Tea');
    const chai = await kit.seedProduct({
      categoryId: category.id,
      variants: [
        {
          sku: 'CHAI-250',
          barcode: '890',
          pricing: { selling: { amount: '10000', currency: 'INR' } },
        },
      ],
    });
    await kit.seedProduct({
      name: 'Green Tea',
      variants: [{ sku: 'TEA-GRN', pricing: { selling: { amount: '5000', currency: 'INR' } } }],
    });
    const viewer = kit.context({ permissions: ['product.view'] });
    expect(unwrapOrThrow(await kit.getProduct.execute({ productId: chai.id }, viewer)).id).toBe(
      chai.id,
    );
    const missing = await kit.getProduct.execute({ productId: chai.id }, kit.ownerB);
    expect(!missing.ok && missing.error.code).toBe('CATALOG_PRODUCT_NOT_FOUND');
    const page = unwrapOrThrow(await kit.listProducts.execute({ sort: 'name', limit: 1 }, viewer));
    expect(page.items.map((p) => p.name)).toEqual(['Green Tea']);
    expect(page.nextCursor).not.toBeNull();
    const next = unwrapOrThrow(
      await kit.listProducts.execute(
        { sort: 'name', limit: 1, cursor: page.nextCursor ?? undefined },
        viewer,
      ),
    );
    expect(next.items.map((p) => p.name)).toEqual(['Masala Chai']);
    const inCategory = unwrapOrThrow(
      await kit.listProducts.execute({ filter: { categoryId: category.id } }, viewer),
    );
    expect(inCategory.items.map((p) => p.id)).toEqual([chai.id]);
    const hits = unwrapOrThrow(await kit.searchProducts.execute({ query: 'chai' }, viewer));
    expect(hits.map((h) => h.sku)).toEqual(['CHAI-250']);
    const scanned = unwrapOrThrow(await kit.lookupByBarcode.execute({ code: '890' }, viewer));
    expect(scanned).toMatchObject({
      productId: chai.id,
      sku: 'CHAI-250',
      categoryPath: 'Tea',
      displayName: 'Masala Chai',
    });
    expect(unwrapOrThrow(await kit.lookupByBarcode.execute({ code: 'nope' }, viewer))).toBeNull();
    const variantId = chai.variants[0]?.id ?? '';
    const snapshots = unwrapOrThrow(
      await kit.getSnapshots.execute({ variantIds: [variantId, variantId] }, viewer),
    );
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toMatchObject({
      variantId,
      sellingPrice: { amount: '10000', currency: 'INR' },
      hsnSac: '0902',
      taxRateBasisPoints: 500,
      categoryId: category.id,
      categoryPath: 'Tea',
    });
    await kit.updateProduct.execute(
      { productId: chai.id, expectedVersion: 1, name: 'Renamed' },
      kit.ownerA,
    );
    expect(snapshots[0]?.name).toBe('Masala Chai');
    const noPermission = await kit.listProducts.execute({}, kit.context({ permissions: [] }));
    expect(!noPermission.ok && noPermission.error.code).toBe('FORBIDDEN');
    const badInput = await kit.searchProducts.execute({ query: '' }, viewer);
    expect(!badInput.ok && badInput.error.code).toBe('VALIDATION_FAILED');
  });
});
