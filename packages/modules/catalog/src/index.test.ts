import { defineHandler } from '@pravah/events';
import { ok } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import * as api from './index';
import {
  CatalogErrors,
  CsvSpreadsheetCodec,
  MODULE_NAME,
  Product,
  ProductInputSchema,
  createCatalogModule,
  createCatalogTestKit,
  createInMemoryCatalog,
  createSupabaseCatalog,
} from './index';

describe('catalog module', () => {
  it('exposes its name and the composition helpers', () => {
    expect(MODULE_NAME).toBe('catalog');
    const catalog = createInMemoryCatalog();
    expect(catalog.createProduct).toBeDefined();
    expect(createCatalogModule(catalog.deps).listProducts).toBeDefined();
    expect(typeof createSupabaseCatalog).toBe('function');
    expect(typeof Product.create).toBe('function');
    expect(new CsvSpreadsheetCodec().parse('', 'csv').ok).toBe(true);
    expect(CatalogErrors.ProductNotFound.code).toBe('CATALOG_PRODUCT_NOT_FOUND');
    expect(ProductInputSchema.safeParse({}).success).toBe(false);
  });

  it('does not re-export the Vitest contract suites (runtime imports must not load Vitest)', () => {
    expect(Object.keys(api).filter((name) => name.endsWith('Contract'))).toEqual([]);
  });

  it('ships a test kit built from runtime packages, on the shared well-known tenants', async () => {
    expect(api.TEST_ORGANIZATION_A).toBe(WELL_KNOWN.organizationA);
    expect(api.TEST_ORGANIZATION_B).toBe(WELL_KNOWN.organizationB);
    expect(api.TEST_OWNER_A).toBe(WELL_KNOWN.ownerA);
    expect(api.TEST_OWNER_B).toBe(WELL_KNOWN.ownerB);
    const kit = createCatalogTestKit();
    const seen: string[] = [];
    kit.harness.subscribe([
      defineHandler({
        name: 'catalog.test-recorder',
        event: 'ProductPublished',
        handle: (event) => {
          seen.push(event.payload.productId);
          return Promise.resolve(ok());
        },
      }),
    ]);
    const product = await kit.seedProduct();
    await kit.publishToMarketplace.execute({ productId: product.id }, kit.ownerA);
    expect(seen).toEqual([product.id]);
  });
});
