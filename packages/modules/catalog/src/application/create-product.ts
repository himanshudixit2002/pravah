import { ensureRemaining, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadCategory, requireMember } from './access';
import { PERMISSIONS, PRODUCTS_LIMIT, type CatalogDeps } from './deps';
import { toProductDto } from './dto';
import { chooseSlug, toDetails, toMediaDrafts, toVariantDrafts } from './mappers';
import { parseInput } from './validate';
import { ProductInputSchema, type ProductDto, type ProductInput } from '../contracts/product';
import { CatalogErrors } from '../domain/errors';
import { Product } from '../domain/product';

/**
 * Creates a product with its variants and media. Counts against the `products` plan limit
 * (Starter: 50). Media file ids are checked through `FileLookup`; the slug is derived from the
 * name when not supplied and made unique within the organization.
 */
export class CreateProductUseCase {
  constructor(
    private readonly deps: Pick<
      CatalogDeps,
      'products' | 'categories' | 'files' | 'entitlements' | 'ids'
    >,
  ) {}

  async execute(input: ProductInput, ctx: ActorContext): AsyncResult<ProductDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const organizationId = member.value;
    const parsed = parseInput(ProductInputSchema, input);
    if (!parsed.ok) return parsed;
    const limit = await ensureRemaining(this.deps.entitlements, organizationId, PRODUCTS_LIMIT);
    if (!limit.ok) return limit;
    if (parsed.value.categoryId !== null) {
      const category = await loadCategory(this.deps, organizationId, parsed.value.categoryId);
      if (!category.ok) return category;
    }
    const slug = await chooseSlug(
      (candidate) => this.deps.products.slugExists(organizationId, candidate),
      parsed.value.slug,
      parsed.value.name,
      (taken) => err(CatalogErrors.SlugTaken({ slug: taken })),
    );
    if (!slug.ok) return slug;
    const variants = toVariantDrafts(parsed.value.variants, parsed.value.unit);
    if (!variants.ok) return variants;
    const media = toMediaDrafts(parsed.value.media);
    const files = await this.deps.files.existing(
      organizationId,
      media.map((m) => m.fileId),
    );
    if (!files.ok) return files;
    const missing = media.filter((m) => !files.value.has(m.fileId));
    if (missing.length > 0) {
      return err(CatalogErrors.FileNotFound({ fileIds: missing.map((m) => m.fileId) }));
    }
    const product = Product.create({
      id: this.deps.ids.next(),
      organizationId,
      details: toDetails(parsed.value, slug.value),
      status: parsed.value.status,
      hasVariants: parsed.value.hasVariants,
      optionAxes: parsed.value.optionAxes,
      variants: variants.value,
      media,
      newVariantId: () => this.deps.ids.next(),
      newMediaId: () => this.deps.ids.next(),
      actorId: ctx.actorId,
      now: ctx.clock.now(),
    });
    if (!product.ok) return product;
    const inserted = await this.deps.products.insert(product.value, {
      idempotencyKey: parsed.value.idempotencyKey,
      correlationId: ctx.correlationId,
    });
    if (!inserted.ok) return inserted;
    return ok(toProductDto(inserted.value));
  }
}
