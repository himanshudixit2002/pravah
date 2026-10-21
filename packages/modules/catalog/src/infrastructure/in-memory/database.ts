import { type Clock } from '@pravah/kernel';
import { type CategoryProps } from '../../domain/category';
import { type CollectionProps } from '../../domain/collection';
import { type ProductProps } from '../../domain/product';

/**
 * One shared store for the in-memory adapters, mirroring the tables, so cross-table effects of the
 * SQL functions (category deletion reassigning products, collection filters) can be reproduced.
 */
export class InMemoryCatalogDatabase {
  readonly products = new Map<string, ProductProps>();
  readonly categories = new Map<string, CategoryProps>();
  readonly collections = new Map<string, CollectionProps>();
  /** `<organization>:<key>` -> product id, what `app.idempotency_keys` holds for creates. */
  readonly idempotency = new Map<string, string>();

  constructor(readonly clock: Clock) {}

  productsOf(organizationId: string): ProductProps[] {
    return [...this.products.values()].filter((p) => p.organizationId === organizationId);
  }

  categoriesOf(organizationId: string): CategoryProps[] {
    return [...this.categories.values()].filter(
      (c) => c.organizationId === organizationId && c.deletedAt === null,
    );
  }

  collectionsOf(organizationId: string): CollectionProps[] {
    return [...this.collections.values()].filter(
      (c) => c.organizationId === organizationId && c.deletedAt === null,
    );
  }
}
