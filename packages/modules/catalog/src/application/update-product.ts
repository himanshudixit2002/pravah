import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadCategory, loadProduct, mutationMeta, requireMember, requireVersion } from './access';
import { PERMISSIONS, type CatalogDeps } from './deps';
import { toProductDto } from './dto';
import { toTaxPatch } from './mappers';
import { parseInput } from './validate';
import {
  UpdateProductInputSchema,
  type ProductDto,
  type UpdateProductInput,
} from '../contracts/product';
import { CatalogErrors } from '../domain/errors';
import { type ProductDetails } from '../domain/product-details';

/** Patches the editable details (name, tax, category, tags, ...) with optimistic concurrency. */
export class UpdateProductUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'products' | 'categories' | 'ids'>) {}

  async execute(input: UpdateProductInput, ctx: ActorContext): AsyncResult<ProductDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const organizationId = member.value;
    const parsed = parseInput(UpdateProductInputSchema, input);
    if (!parsed.ok) return parsed;
    const patch = parsed.value;
    const loaded = await loadProduct(this.deps, organizationId, patch.productId);
    if (!loaded.ok) return loaded;
    const product = loaded.value;
    const version = requireVersion(product, patch.expectedVersion);
    if (!version.ok) return version;
    if (patch.slug !== undefined && patch.slug !== product.snapshot().slug) {
      const taken = await this.deps.products.slugExists(organizationId, patch.slug, product.id);
      if (!taken.ok) return taken;
      if (taken.value) return err(CatalogErrors.SlugTaken({ slug: patch.slug }));
    }
    if (patch.categoryId !== undefined && patch.categoryId !== null) {
      const category = await loadCategory(this.deps, organizationId, patch.categoryId);
      if (!category.ok) return category;
    }
    const current = product.snapshot();
    const details: ProductDetails = {
      type: patch.type ?? current.type,
      name: patch.name ?? current.name,
      slug: patch.slug ?? current.slug,
      description: patch.description === undefined ? current.description : patch.description,
      categoryId:
        patch.categoryId === undefined
          ? current.categoryId
          : patch.categoryId === null
            ? null
            : (patch.categoryId as ProductDetails['categoryId']),
      tags: patch.tags ?? current.tags,
      tax: { ...current.tax, ...toTaxPatch(patch.tax ?? {}) },
      unit: patch.unit ?? current.unit,
      attributes: patch.attributes ?? current.attributes,
    };
    const updated = product.updateDetails(details, patch.status, mutationMeta(ctx, this.deps.ids));
    if (!updated.ok) return updated;
    const saved = await this.deps.products.save(product, { correlationId: ctx.correlationId });
    if (!saved.ok) return saved;
    return ok(toProductDto(saved.value));
  }
}
