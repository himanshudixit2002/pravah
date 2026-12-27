import { IMAGE_FILE, IMAGE_FILE_2, createCatalogTestKit } from '@pravah/catalog';
import { describe, expect, it } from 'vitest';
import { createProductWithExtras, saveProductChanges } from './save-product';

const money = (amount: string) => ({ amount, currency: 'INR' });

describe('saveProductChanges', () => {
  it('saves each changed part with the version the previous step returned', async () => {
    const kit = createCatalogTestKit();
    const product = await kit.seedProduct();
    const collection = await kit.createCollection.execute({ name: 'Festive' }, kit.ownerA);
    if (!collection.ok) throw new Error(collection.error.code);
    const [variant] = product.variants;

    const result = await saveProductChanges(kit, kit.ownerA, {
      productId: product.id,
      expectedVersion: product.version,
      changes: {
        details: { name: 'Masala chai 250 g', tags: ['tea'] },
        structure: {
          hasVariants: false,
          optionAxes: [],
          variants: [{ id: variant?.id, sku: 'CHAI-250', pricing: { selling: money('9500'), mrp: money('12000') } }],
        },
        media: [
          { fileId: IMAGE_FILE_2, kind: 'image', isPrimary: true },
          { fileId: IMAGE_FILE, kind: 'image' },
        ],
        showcase: { published: true, featured: true },
        collections: { add: [collection.value.id], remove: [] },
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.failed).toBeNull();
    const saved = result.value.product;
    expect(saved.name).toBe('Masala chai 250 g');
    expect(saved.variants[0]?.pricing.selling).toEqual(money('9500'));
    expect(saved.primaryImageFileId).toBe(IMAGE_FILE_2);
    expect(saved.isPublished).toBe(true);
    expect(saved.isFeatured).toBe(true);
    const updated = await kit.getCollection.execute({ collectionId: collection.value.id }, kit.ownerA);
    expect(updated.ok && updated.value.productIds).toEqual([product.id]);
  });

  it('fails the whole save when the first step fails, pointing a taken SKU at its row', async () => {
    const kit = createCatalogTestKit();
    await kit.seedProduct({ name: 'Ginger tea', variants: [{ sku: 'GINGER', pricing: { selling: money('100') } }] });
    const product = await kit.seedProduct();
    const [variant] = product.variants;

    const result = await saveProductChanges(kit, kit.ownerA, {
      productId: product.id,
      expectedVersion: product.version,
      changes: {
        structure: {
          hasVariants: false,
          optionAxes: [],
          variants: [{ id: variant?.id, sku: 'ginger', pricing: { selling: money('100') } }],
        },
      },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('CATALOG_SKU_TAKEN');
    expect(result.error.details.field).toBe('variants.0.sku');
  });

  it('keeps what was saved and reports the step that failed later', async () => {
    const kit = createCatalogTestKit();
    const product = await kit.seedProduct();

    const result = await saveProductChanges(kit, kit.ownerA, {
      productId: product.id,
      expectedVersion: product.version,
      changes: {
        details: { name: 'Chai', status: 'draft' },
        showcase: { published: true, featured: false },
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.product.name).toBe('Chai');
    expect(result.value.product.isPublished).toBe(false);
    expect(result.value.failed).toEqual({ step: 'showcase', code: 'CATALOG_NOT_PUBLISHABLE' });
  });

  it('refuses a stale version', async () => {
    const kit = createCatalogTestKit();
    const product = await kit.seedProduct();
    const result = await saveProductChanges(kit, kit.ownerA, {
      productId: product.id,
      expectedVersion: product.version + 1,
      changes: { details: { name: 'Chai' } },
    });
    expect(result.ok ? null : result.error.code).toBe('CONFLICT');
  });
});

describe('createProductWithExtras', () => {
  it('creates, publishes and adds the product to collections', async () => {
    const kit = createCatalogTestKit();
    const collection = await kit.createCollection.execute({ name: 'New arrivals' }, kit.ownerA);
    if (!collection.ok) throw new Error(collection.error.code);

    const result = await createProductWithExtras(kit, kit.ownerA, {
      product: kit.productInput(),
      showcase: { published: true, featured: false },
      collections: { add: [collection.value.id], remove: [] },
    });

    expect(result.ok && result.value.failed).toBeNull();
    expect(result.ok && result.value.product.isPublished).toBe(true);
    const updated = await kit.getCollection.execute({ collectionId: collection.value.id }, kit.ownerA);
    expect(updated.ok && updated.value.productIds.length).toBe(1);
  });

  it('reports a failed publish but keeps the created product', async () => {
    const kit = createCatalogTestKit();
    const result = await createProductWithExtras(kit, kit.ownerA, {
      product: kit.productInput({ media: [] }),
      showcase: { published: true, featured: false },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.product.isPublished).toBe(false);
    expect(result.value.failed).toEqual({ step: 'showcase', code: 'CATALOG_MEDIA_REQUIRED' });
  });

  it('points a taken SKU of a new product at its row', async () => {
    const kit = createCatalogTestKit();
    await kit.seedProduct();
    const result = await createProductWithExtras(kit, kit.ownerA, {
      product: kit.productInput({ name: 'Another chai' }),
    });
    expect(result.ok ? null : result.error.details.field).toBe('variants.0.sku');
  });
});
