import { ensureRemaining, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadProduct, mutationMeta, requireMember, requireVersion } from './access';
import { PERMISSIONS, PRODUCTS_LIMIT, type CatalogDeps } from './deps';
import { toProductDto } from './dto';
import { parseInput } from './validate';
import { ProductRefInputSchema, type ProductDto, type ProductRefInput } from '../contracts/product';

/** Brings an archived product back as a draft; it counts against the plan limit again. */
export class RestoreProductUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'products' | 'entitlements' | 'ids'>) {}

  async execute(input: ProductRefInput, ctx: ActorContext): AsyncResult<ProductDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const parsed = parseInput(ProductRefInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await loadProduct(this.deps, member.value, parsed.value.productId);
    if (!loaded.ok) return loaded;
    const version = requireVersion(loaded.value, parsed.value.expectedVersion);
    if (!version.ok) return version;
    const limit = await ensureRemaining(this.deps.entitlements, member.value, PRODUCTS_LIMIT);
    if (!limit.ok) return limit;
    const restored = loaded.value.restore(mutationMeta(ctx, this.deps.ids));
    if (!restored.ok) return restored;
    const saved = await this.deps.products.save(loaded.value, { correlationId: ctx.correlationId });
    if (!saved.ok) return saved;
    return ok(toProductDto(saved.value));
  }
}
