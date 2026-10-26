import {
  type CategoryRepository,
  type CollectionRepository,
  type Product,
  type ProductRepository,
} from '@pravah/catalog';
import { asId, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type PublishedProductSource } from '../../domain/ports';
import { type PublishedProductSnapshot } from '../../domain/public-product';
import { type ProductId } from '../../domain/types';

/**
 * The catalog's current facts of one product, through its repositories (the worker passes the
 * service-role ones): active variants with selling price and MRP, image media in order, the
 * platform key of its category and the collections that list it now.
 */
export class CatalogPublishedProductSource implements PublishedProductSource {
  constructor(
    private readonly products: Pick<ProductRepository, 'findById'>,
    private readonly categories: Pick<CategoryRepository, 'findById'>,
    private readonly collections: Pick<CollectionRepository, 'list'>,
    private readonly now: () => Date,
  ) {}

  async get(
    organizationId: OrganizationId,
    productId: ProductId,
  ): AsyncResult<PublishedProductSnapshot | null> {
    const found = await this.products.findById(organizationId, asId<'ProductId'>(productId));
    if (!found.ok) return found;
    if (found.value === null) return ok(null);
    const product = found.value;
    const p = product.snapshot();
    let categoryKey: string | null = null;
    if (p.categoryId !== null) {
      const category = await this.categories.findById(organizationId, p.categoryId);
      if (!category.ok) return category;
      categoryKey = category.value?.snapshot().platformCategoryKey ?? null;
    }
    const collections = await this.collections.list(organizationId, { visibleAt: this.now() });
    if (!collections.ok) return collections;
    return ok(
      this.snapshot(
        product,
        categoryKey,
        collections.value.filter((c) => c.snapshot().productIds.includes(p.id)).map((c) => c.id),
      ),
    );
  }

  private snapshot(
    product: Product,
    categoryKey: string | null,
    collectionIds: readonly string[],
  ): PublishedProductSnapshot {
    const p = product.snapshot();
    const images = [...p.media]
      .filter((m) => m.kind === 'image')
      .sort((a, b) => a.sortOrder - b.sortOrder);
    return {
      productId: asId<'ProductId'>(p.id),
      organizationId: p.organizationId,
      isPublished: p.isPublished && p.status === 'active' && p.deletedAt === null,
      isFeatured: p.isFeatured,
      slug: p.slug,
      name: p.name,
      description: p.description,
      productType: p.type,
      unit: p.unit,
      tags: p.tags,
      categoryKey,
      primaryImageFileId:
        p.primaryImageFileId === null ? null : asId<'FileId'>(p.primaryImageFileId),
      imageFileIds: images.map((m) => asId<'FileId'>(m.fileId)),
      collectionIds,
      variants: p.variants
        .filter((v) => v.isActive)
        .map((v) => ({
          id: v.id,
          name: v.name,
          options: v.options,
          price: v.pricing.selling,
          mrp: v.pricing.mrp,
          isDefault: v.isDefault,
        })),
      publishedAt: p.publishedAt ?? p.updatedAt,
    };
  }
}
