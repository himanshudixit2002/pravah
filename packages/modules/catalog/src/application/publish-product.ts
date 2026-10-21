import { ensureFeature, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadProduct, mutationMeta, requireMember } from './access';
import { PERMISSIONS, SHOWCASE_FEATURE, type CatalogDeps } from './deps';
import { toProductDto } from './dto';
import { parseInput } from './validate';
import {
  PublishProductInputSchema,
  type ProductDto,
  type PublishProductInput,
} from '../contracts/product';

/**
 * Lists an active, illustrated product on the marketplace (`ProductPublished`). A basic listing
 * is available on every plan; featuring it needs `marketplace.showcase`.
 */
export class PublishToMarketplaceUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'products' | 'entitlements' | 'ids'>) {}

  async execute(input: PublishProductInput, ctx: ActorContext): AsyncResult<ProductDto> {
    const member = requireMember(ctx, PERMISSIONS.publish);
    if (!member.ok) return member;
    const parsed = parseInput(PublishProductInputSchema, input);
    if (!parsed.ok) return parsed;
    if (parsed.value.featured) {
      const feature = await ensureFeature(this.deps.entitlements, member.value, SHOWCASE_FEATURE);
      if (!feature.ok) return feature;
    }
    const loaded = await loadProduct(this.deps, member.value, parsed.value.productId);
    if (!loaded.ok) return loaded;
    const published = loaded.value.publish(parsed.value.featured, mutationMeta(ctx, this.deps.ids));
    if (!published.ok) return published;
    const saved = await this.deps.products.setPublished(loaded.value, {
      correlationId: ctx.correlationId,
    });
    if (!saved.ok) return saved;
    return ok(toProductDto(saved.value));
  }
}
