import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadProduct, mutationMeta, requireMember } from './access';
import { PERMISSIONS, type CatalogDeps } from './deps';
import { toProductDto } from './dto';
import { parseInput } from './validate';
import {
  UnpublishProductInputSchema,
  type ProductDto,
  type UnpublishProductInput,
} from '../contracts/product';

/** Removes a product from the marketplace (`ProductUnpublished`); a no-op when not listed. */
export class UnpublishProductUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'products' | 'ids'>) {}

  async execute(input: UnpublishProductInput, ctx: ActorContext): AsyncResult<ProductDto> {
    const member = requireMember(ctx, PERMISSIONS.publish);
    if (!member.ok) return member;
    const parsed = parseInput(UnpublishProductInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await loadProduct(this.deps, member.value, parsed.value.productId);
    if (!loaded.ok) return loaded;
    if (!loaded.value.isPublished) return ok(toProductDto(loaded.value));
    const unpublished = loaded.value.unpublish(mutationMeta(ctx, this.deps.ids));
    if (!unpublished.ok) return unpublished;
    const saved = await this.deps.products.setPublished(loaded.value, {
      correlationId: ctx.correlationId,
    });
    if (!saved.ok) return saved;
    return ok(toProductDto(saved.value));
  }
}
