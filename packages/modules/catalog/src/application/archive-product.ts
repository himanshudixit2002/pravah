import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadProduct, mutationMeta, requireMember, requireVersion } from './access';
import { PERMISSIONS, type CatalogDeps } from './deps';
import { toProductDto } from './dto';
import { parseInput } from './validate';
import { ProductRefInputSchema, type ProductDto, type ProductRefInput } from '../contracts/product';

/** Archives (soft-deletes) a product; it leaves the marketplace and the plan count. */
export class ArchiveProductUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'products' | 'ids'>) {}

  async execute(input: ProductRefInput, ctx: ActorContext): AsyncResult<ProductDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const parsed = parseInput(ProductRefInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await loadProduct(this.deps, member.value, parsed.value.productId);
    if (!loaded.ok) return loaded;
    const version = requireVersion(loaded.value, parsed.value.expectedVersion);
    if (!version.ok) return version;
    const archived = loaded.value.archive(mutationMeta(ctx, this.deps.ids));
    if (!archived.ok) return archived;
    const saved = await this.deps.products.save(loaded.value, { correlationId: ctx.correlationId });
    if (!saved.ok) return saved;
    return ok(toProductDto(saved.value));
  }
}
