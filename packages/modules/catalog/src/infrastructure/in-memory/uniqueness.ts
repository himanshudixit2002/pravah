import { err, ok, type Result } from '@pravah/kernel';
import { type InMemoryCatalogDatabase } from './database';
import { CatalogErrors } from '../../domain/errors';
import { type ProductProps } from '../../domain/product';

/** Mirrors the unique indexes: slug per organization, SKU and barcode per organization (active variants). */
export function checkProductUnique(db: InMemoryCatalogDatabase, props: ProductProps): Result<void> {
  for (const other of db.productsOf(props.organizationId)) {
    if (other.id === props.id) continue;
    if (other.slug === props.slug) return err(CatalogErrors.SlugTaken({ slug: props.slug }));
    for (const variant of props.variants) {
      if (!variant.isActive) continue;
      for (const theirs of other.variants) {
        if (!theirs.isActive) continue;
        if (variant.sku !== null && theirs.sku === variant.sku) {
          return err(CatalogErrors.SkuTaken({ sku: variant.sku, productId: other.id }));
        }
        if (variant.barcode !== null && theirs.barcode === variant.barcode) {
          return err(CatalogErrors.BarcodeTaken({ barcode: variant.barcode, productId: other.id }));
        }
      }
    }
  }
  return ok();
}
