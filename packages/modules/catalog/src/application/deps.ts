import { type EntitlementService, type IdGenerator } from '@pravah/kernel';
import {
  type BarcodeLookup,
  type CategoryRepository,
  type CollectionRepository,
  type FileLookup,
  type ProductRepository,
  type ProductSearch,
  type SpreadsheetCodec,
} from '../domain/ports';

/**
 * Everything the use cases of this context need; built once by `createCatalogModule`. Events are
 * appended by the repositories as part of their writes (ADR-0051), so there is no publisher here.
 */
export interface CatalogDeps {
  readonly products: ProductRepository;
  readonly categories: CategoryRepository;
  readonly collections: CollectionRepository;
  readonly search: ProductSearch;
  readonly barcodes: BarcodeLookup;
  readonly codec: SpreadsheetCodec;
  readonly files: FileLookup;
  readonly entitlements: EntitlementService;
  readonly ids: IdGenerator;
}

/** Permission keys this context checks (seeded by the foundation migration). */
export const PERMISSIONS = {
  view: 'product.view',
  manage: 'product.manage',
  publish: 'product.publish',
} as const;

/** The plan feature that unlocks featured products and collections; basic listing needs none. */
export const SHOWCASE_FEATURE = 'marketplace.showcase' as const;
/** The plan limit `CreateProduct` and `ImportProducts` count against. */
export const PRODUCTS_LIMIT = 'products' as const;
