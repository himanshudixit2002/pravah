import { ensureFeature, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadProduct, mutationMeta, requireMember } from './access';
import { PERMISSIONS, SHOWCASE_FEATURE, type CatalogDeps } from './deps';
import { toProductDto } from './dto';
import { parseInput } from './validate';
import {
  FeatureProductInputSchema,
  type FeatureProductInput,
  type ProductDto,
} from '../contracts/product';

/** Flags a published product as featured on the storefront (plan feature `marketplace.showcase`). */
export class FeatureProductUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'products' | 'entitlements' | 'ids'>) {}

  async execute(input: FeatureProductInput, ctx: ActorContext): AsyncResult<ProductDto> {
    const member = requireMember(ctx, PERMISSIONS.publish);
    if (!member.ok) return member;
    const parsed = parseInput(FeatureProductInputSchema, input);
    if (!parsed.ok) return parsed;
    if (parsed.value.featured) {
      const feature = await ensureFeature(this.deps.entitlements, member.value, SHOWCASE_FEATURE);
      if (!feature.ok) return feature;
    }
    const loaded = await loadProduct(this.deps, member.value, parsed.value.productId);
    if (!loaded.ok) return loaded;
    const featured = loaded.value.setFeatured(
      parsed.value.featured,
      mutationMeta(ctx, this.deps.ids),
    );
    if (!featured.ok) return featured;
    const saved = await this.deps.products.setPublished(loaded.value, {
      correlationId: ctx.correlationId,
    });
    if (!saved.ok) return saved;
    return ok(toProductDto(saved.value));
  }
}
