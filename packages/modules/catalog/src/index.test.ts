import { describe, expect, it } from 'vitest';
import {
  CatalogErrors,
  CsvSpreadsheetCodec,
  MODULE_NAME,
  Product,
  ProductInputSchema,
  createCatalogModule,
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
});
